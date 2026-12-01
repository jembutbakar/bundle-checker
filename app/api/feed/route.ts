import { NextResponse } from "next/server";

// Live launches feed — the one genuinely good idea from Gemini's Montra
// X-Ray: a feed of fresh Elysium tokens, one tap to scan each.
// Two tabs:
//   new      — newest launches. Montra first (usually 403/429 from
//              Vercel), DexScreener token profiles as the working fallback.
//   trending — top 24h volume, from GeckoTerminal trending pools,
//              re-sorted by h24 volume (GeckoTerminal's own order is
//              "trending", not volume).
// The source is always labeled in the response — never present one
// source's data as another's.
export const maxDuration = 30;

export interface FeedItem {
  address: string;
  name: string | null;
  symbol: string | null;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
  launchedAt: number | null;
}

type Source = "montra" | "dexscreener" | "geckoterminal";

const cache: Record<string, { at: number; data: { source: Source; items: FeedItem[] } }> = {};

async function fetchJson(url: string, ms = 8000): Promise<unknown | null> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    const res = await fetch(url, { signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) return null;
    return (await res.json()) as unknown;
  } catch {
    return null;
  }
}

async function getNew(): Promise<{ source: Source; items: FeedItem[] }> {
  // 1) Montra newest — best effort, usually blocked from Vercel.
  const montra = await fetchJson("https://montraxyz.com/api/tokens?sort=newest&limit=12", 6000);
  const mTokens = (montra as { tokens?: unknown[] } | null)?.tokens;
  if (Array.isArray(mTokens) && mTokens.length > 0) {
    const items: FeedItem[] = mTokens
      .slice(0, 12)
      .map((t) => {
        const x = t as Record<string, unknown>;
        return {
          address: String(x.address ?? ""),
          name: (x.name as string | undefined) ?? null,
          symbol: (x.symbol as string | undefined) ?? null,
          marketCapUsd: (x.marketCapUsd as number | undefined) ?? null,
          volume24hUsd: (x.volume24hUsd as number | undefined) ?? null,
          launchedAt: (x.launchedAt as number | undefined) ?? null,
        };
      })
      .filter((i) => i.address);
    // Newest first — the upstream list isn't sorted by launch time.
    items.sort((a, b) => (b.launchedAt ?? 0) - (a.launchedAt ?? 0));
    if (items.length > 0) return { source: "montra", items };
  }

  // 2) DexScreener token profiles — the working fallback.
  // Profiles carry no market data, so one batched tokens call (up to 30
  // addresses) fills MC / 24h vol / launch time for the whole list.
  const profiles = await fetchJson("https://api.dexscreener.com/token-profiles/latest/v1", 8000);
  const ely = (Array.isArray(profiles) ? profiles : [])
    .filter((p) => (p as { chainId?: string }).chainId === "elysium")
    .slice(0, 12) as { tokenAddress: string }[];
  if (ely.length === 0) return { source: "dexscreener", items: [] };
  const addrs = ely.map((p) => p.tokenAddress).join(",");
  const dex = await fetchJson(`https://api.dexscreener.com/latest/dex/tokens/${addrs}`, 8000);
  const pairByAddr = new Map<string, Record<string, unknown>>();
  for (const pr of ((dex as { pairs?: unknown[] } | null)?.pairs ?? [])) {
    const p = pr as {
      chainId?: string;
      baseToken?: { address?: string; name?: string; symbol?: string };
      marketCap?: number;
      fdv?: number;
      volume?: { h24?: number };
      pairCreatedAt?: number;
    };
    const a = p.baseToken?.address?.toLowerCase();
    if (a && p.chainId === "elysium" && !pairByAddr.has(a)) pairByAddr.set(a, p as unknown as Record<string, unknown>);
  }
  const items: FeedItem[] = ely.map((p) => {
    const pr = pairByAddr.get(p.tokenAddress.toLowerCase());
    const base = pr?.baseToken as { name?: string; symbol?: string } | undefined;
    const vol = pr?.volume as { h24?: number } | undefined;
    return {
      address: p.tokenAddress,
      name: base?.name ?? null,
      symbol: base?.symbol ?? null,
      marketCapUsd: (pr?.marketCap as number | undefined) ?? (pr?.fdv as number | undefined) ?? null,
      volume24hUsd: vol?.h24 ?? null,
      launchedAt: (pr?.pairCreatedAt as number | undefined) ?? null,
    };
  });
  // Newest first — profiles come back in profile order, not launch order.
  items.sort((a, b) => (b.launchedAt ?? 0) - (a.launchedAt ?? 0));
  return { source: "dexscreener", items };
}

async function getTrending(): Promise<{ source: Source; items: FeedItem[] }> {
  const gt = await fetchJson("https://api.geckoterminal.com/api/v2/networks/elysium/trending_pools", 8000);
  const pools = ((gt as { data?: unknown[] } | null)?.data ?? []) as {
    attributes?: {
      name?: string;
      market_cap_usd?: string | null;
      fdv_usd?: string | null;
      volume_usd?: { h24?: string };
      pool_created_at?: string;
    };
    relationships?: { base_token?: { data?: { id?: string } } };
  }[];
  const items: FeedItem[] = [];
  for (const pool of pools) {
    const id = pool.relationships?.base_token?.data?.id ?? "";
    const addr = id.startsWith("elysium_") ? id.slice(8) : "";
    if (!/^0x[0-9a-fA-F]{40}$/.test(addr)) continue;
    const a = pool.attributes ?? {};
    const sym = (a.name ?? "").split(" / ")[0]?.trim() || null;
    items.push({
      address: addr,
      name: sym,
      symbol: sym,
      marketCapUsd: a.market_cap_usd ? parseFloat(a.market_cap_usd) : a.fdv_usd ? parseFloat(a.fdv_usd) : null,
      volume24hUsd: a.volume_usd?.h24 ? parseFloat(a.volume_usd.h24) : null,
      launchedAt: a.pool_created_at ? Date.parse(a.pool_created_at) : null,
    });
  }
  // Top volume first — GeckoTerminal's trending order is not volume order.
  // Dedupe by token: one token can be the base of several trending pools
  // (MONTRA showed up 3x) — keep only its highest-volume pool, else the
  // feed reads like the same duplicate-row bug Gemini's had.
  const byAddr = new Map<string, FeedItem>();
  for (const it of items) {
    const prev = byAddr.get(it.address.toLowerCase());
    if (!prev || (it.volume24hUsd ?? 0) > (prev.volume24hUsd ?? 0)) byAddr.set(it.address.toLowerCase(), it);
  }
  const deduped = [...byAddr.values()];
  deduped.sort((x, y) => (y.volume24hUsd ?? 0) - (x.volume24hUsd ?? 0));
  return { source: "geckoterminal", items: deduped.slice(0, 12) };
}

export async function GET(req: Request) {
  const tab = new URL(req.url).searchParams.get("tab") === "trending" ? "trending" : "new";
  const c = cache[tab];
  if (c && Date.now() - c.at < 60 * 1000) return NextResponse.json(c.data);
  const data = tab === "trending" ? await getTrending() : await getNew();
  cache[tab] = { at: Date.now(), data };
  return NextResponse.json(data);
}
