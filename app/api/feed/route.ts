import { NextResponse } from "next/server";

// Live launches feed — the one genuinely good idea from Gemini's Montra
// X-Ray: a feed of fresh Elysium tokens, one tap to scan each.
// Sources: Montra's own newest list first (usually 403/429 from Vercel),
// DexScreener token profiles as the working fallback. The source is always
// labeled in the response — never present one source's data as the other's.
export const maxDuration = 30;

export interface FeedItem {
  address: string;
  name: string | null;
  symbol: string | null;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
  launchedAt: number | null;
}

let cache: { at: number; data: { source: "montra" | "dexscreener"; items: FeedItem[] } } | null = null;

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

export async function GET() {
  if (cache && Date.now() - cache.at < 5 * 60 * 1000) {
    return NextResponse.json(cache.data);
  }

  // 1) Montra newest — best effort, usually blocked from Vercel.
  const montra = await fetchJson("https://montraxyz.com/api/tokens?sort=newest&limit=12", 6000);
  const mTokens = (montra as { tokens?: unknown[] } | null)?.tokens;
  if (Array.isArray(mTokens) && mTokens.length > 0) {
    const items: FeedItem[] = mTokens.slice(0, 12).map((t) => {
      const x = t as Record<string, unknown>;
      return {
        address: String(x.address ?? ""),
        name: (x.name as string | undefined) ?? null,
        symbol: (x.symbol as string | undefined) ?? null,
        marketCapUsd: (x.marketCapUsd as number | undefined) ?? null,
        volume24hUsd: (x.volume24hUsd as number | undefined) ?? null,
        launchedAt: (x.launchedAt as number | undefined) ?? null,
      };
    }).filter((i) => i.address);
    // Newest first — the upstream list isn't sorted by launch time.
    items.sort((a, b) => (b.launchedAt ?? 0) - (a.launchedAt ?? 0));
    if (items.length > 0) {
      cache = { at: Date.now(), data: { source: "montra", items } };
      return NextResponse.json(cache.data);
    }
  }

  // 2) DexScreener token profiles — the working fallback.
  // Profiles carry no market data, so one batched tokens call (up to 30
  // addresses) fills MC / 24h vol / launch time for the whole list.
  const profiles = await fetchJson("https://api.dexscreener.com/token-profiles/latest/v1", 8000);
  const ely = (Array.isArray(profiles) ? profiles : [])
    .filter((p) => (p as { chainId?: string }).chainId === "elysium")
    .slice(0, 12) as { tokenAddress: string }[];
  if (ely.length === 0) {
    return NextResponse.json({ source: "dexscreener", items: [] });
  }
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
  cache = { at: Date.now(), data: { source: "dexscreener", items } };
  return NextResponse.json(cache.data);
}
