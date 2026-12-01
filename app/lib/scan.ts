// Elysium bundle-check engine — pure RPC reads, no API keys.
// Ported from the probe scripts that checked LONGCAT + HYPEBALL on 1 Dec 2026.
// Lesson from HYPEBALL: a holder SNAPSHOT lies (round-trippers end at zero).
// The verdict must read the FLOW: per-wallet volume, round-trip rate, creator
// trading, first-buy timing.

const RPC = "https://rpc.elysium.kinetiq.xyz";
const MONTRA_API = "https://montraxyz.com/api/tokens?search=";
const POOLMGR = "0xe2e105d3f7209a9da11f83ccf3e7398a753823f1";
const BURN = "0x0000000000000000000000000000000000000000";
const TRANSFER_TOPIC =
  "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const BLOCK_MS = 123; // measured on Elysium, 1 Dec 2026
const CHUNK = 50_000;
const CONCURRENCY = 5;

export interface WalletRow {
  address: string;
  buyTokens: number;
  sellTokens: number;
  buyCount: number;
  sellCount: number;
  firstBuyBlock: number | null;
  volSharePct: number;
  roundTripped: boolean;
}

export interface CheckResult {
  address: string;
  name: string | null;
  symbol: string | null;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
  priceUsd: number | null;
  holdersMontra: number | null;
  launchedAt: number | null;
  creator: string | null;
  metaSource: "montra" | "estimated";
  scannedBlocks: { from: number; to: number; logs: number };
  holdersNow: number;
  top10ExPoolSharePct: number;
  top5VolSharePct: number;
  top10VolSharePct: number;
  roundTripRatePct: number;
  buyers: number;
  sellers: number;
  creatorTradedLaunch: boolean;
  creatorBought: boolean;
  earlyBuyerPct: number;
  maxSameBlockBuys: number;
  topIdenticalAmountCount: number;
  freshTop5: number;
  topWallets: WalletRow[];
  firstBuyBuckets: { label: string; count: number }[];
  score: number;
  verdict: "CLEAN" | "WATCH" | "BUNDLED";
  reasons: string[];
}

async function rpc<T>(method: string, params: unknown[], timeoutMs = 20000): Promise<T> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(RPC, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: ctrl.signal,
    });
    const j = (await res.json()) as { result?: T; error?: { message: string } };
    if (j.error) throw new Error(`RPC ${method}: ${j.error.message}`);
    return j.result as T;
  } finally {
    clearTimeout(t);
  }
}

interface MontraToken {
  name?: string;
  symbol?: string;
  marketCapUsd?: number;
  volume24hUsd?: number;
  priceUsd?: number;
  holders?: number;
  launchedAt?: number;
  creator?: string;
  recipient?: string;
}

async function getMontra(address: string): Promise<MontraToken | null> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 6000);
    const res = await fetch(MONTRA_API + address, { signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) return null;
    const j = (await res.json()) as { tokens?: MontraToken[] };
    return j.tokens?.[0] ?? null;
  } catch {
    return null;
  }
}

interface Log {
  topics: string[];
  data: string;
  blockNumber: string;
}

async function scanLogs(address: string, from: number, to: number): Promise<Log[]> {
  const ranges: [number, number][] = [];
  for (let b = from; b <= to; b += CHUNK) ranges.push([b, Math.min(b + CHUNK - 1, to)]);
  const out: Log[] = [];
  for (let i = 0; i < ranges.length; i += CONCURRENCY) {
    const batch = ranges.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      batch.map(([f, t]) =>
        rpc<Log[]>("eth_getLogs", [
          { fromBlock: "0x" + f.toString(16), toBlock: "0x" + t.toString(16), address, topics: [TRANSFER_TOPIC] },
        ]),
      ),
    );
    for (const r of results) out.push(...r);
  }
  return out;
}

const fmt = (n: number) => (Number.isFinite(n) ? n : 0);

export async function checkToken(rawAddress: string): Promise<CheckResult> {
  const address = rawAddress.toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(address)) throw new Error("Invalid contract address");

  const [montra, latestHex] = await Promise.all([
    getMontra(address),
    rpc<string>("eth_blockNumber", []),
  ]);
  const latest = parseInt(latestHex, 16);
  const latestBlock = await rpc<{ timestamp: string }>("eth_getBlockByNumber", ["latest", false]);
  const latestTsMs = parseInt(latestBlock.timestamp, 16) * 1000;

  let from: number;
  let metaSource: "montra" | "estimated" = "montra";
  if (montra?.launchedAt) {
    from = Math.max(0, latest - Math.ceil((latestTsMs - montra.launchedAt) / BLOCK_MS) - 2000);
  } else {
    metaSource = "estimated";
    from = Math.max(0, latest - 150_000); // ~5h of blocks
  }

  const [logs, supplyHex] = await Promise.all([
    scanLogs(address, from, latest),
    rpc<string>("eth_call", [{ to: address, data: "0x18160ddd" }, "latest"]),
  ]);
  const supply = BigInt(supplyHex);
  const supplyNum = Number(supply) / 1e18;

  const balances = new Map<string, bigint>();
  const firstBuy = new Map<string, number>();
  const buyVol = new Map<string, bigint>();
  const sellVol = new Map<string, bigint>();
  const buyN = new Map<string, number>();
  const sellN = new Map<string, number>();
  const buyBlocks = new Map<number, number>();
  const buyAmounts = new Map<string, number>();

  for (const lg of logs) {
    const frm = ("0x" + lg.topics[1].slice(-40)).toLowerCase();
    const to = ("0x" + lg.topics[2].slice(-40)).toLowerCase();
    const val = BigInt(lg.data);
    const blk = parseInt(lg.blockNumber, 16);
    balances.set(frm, (balances.get(frm) ?? 0n) - val);
    balances.set(to, (balances.get(to) ?? 0n) + val);
    if (frm === POOLMGR) {
      buyVol.set(to, (buyVol.get(to) ?? 0n) + val);
      buyN.set(to, (buyN.get(to) ?? 0) + 1);
      buyBlocks.set(blk, (buyBlocks.get(blk) ?? 0) + 1);
      buyAmounts.set(val.toString(), (buyAmounts.get(val.toString()) ?? 0) + 1);
      if (!firstBuy.has(to) || blk < firstBuy.get(to)!) firstBuy.set(to, blk);
    } else if (to === POOLMGR) {
      sellVol.set(frm, (sellVol.get(frm) ?? 0n) + val);
      sellN.set(frm, (sellN.get(frm) ?? 0) + 1);
    }
  }

  const holdersNow = [...balances.entries()].filter(
    ([a, v]) => v > 0n && a !== POOLMGR && a !== BURN,
  ).length;

  const topHolders = [...balances.entries()]
    .filter(([a, v]) => v > 0n && a !== POOLMGR && a !== BURN)
    .sort((a, b) => (b[1] > a[1] ? 1 : -1))
    .slice(0, 10);
  const top10ExPoolSharePct = fmt((Number(topHolders.reduce((s, [, v]) => s + v, 0n)) / Number(supply)) * 100);

  const allWallets = new Set([...buyVol.keys(), ...sellVol.keys()]);
  const totalVol = [...buyVol.values()].reduce((s, v) => s + v, 0n) + [...sellVol.values()].reduce((s, v) => s + v, 0n);
  const ranked = [...allWallets]
    .map((a) => {
      const b = buyVol.get(a) ?? 0n;
      const s = sellVol.get(a) ?? 0n;
      return { a, b, s, vol: b + s };
    })
    .sort((x, y) => (y.vol > x.vol ? 1 : -1));

  const top5Vol = ranked.slice(0, 5).reduce((s, w) => s + w.vol, 0n);
  const top10Vol = ranked.slice(0, 10).reduce((s, w) => s + w.vol, 0n);
  const top5VolSharePct = totalVol > 0n ? fmt((Number(top5Vol) / Number(totalVol)) * 100) : 0;
  const top10VolSharePct = totalVol > 0n ? fmt((Number(top10Vol) / Number(totalVol)) * 100) : 0;

  let roundTrippers = 0;
  for (const a of buyVol.keys()) {
    const b = buyVol.get(a)!;
    const s = sellVol.get(a) ?? 0n;
    if (s * 100n >= b * 95n) roundTrippers++;
  }
  const roundTripRatePct = buyVol.size ? fmt((roundTrippers / buyVol.size) * 100) : 0;

  // Launch block from the DATA, not from Montra: the first Transfer in the
  // scan is the pool seeding / first trade. This keeps the creator window and
  // early-buyer math correct even when Montra metadata is unavailable.
  const launchBlock =
    logs.length > 0
      ? Math.min(...logs.map((l) => parseInt(l.blockNumber, 16)))
      : from + 2000;

  const creator = (montra?.creator ?? montra?.recipient ?? null)?.toLowerCase() ?? null;
  const creatorBuy = creator ? buyVol.get(creator) ?? 0n : 0n;
  const creatorSell = creator ? sellVol.get(creator) ?? 0n : 0n;
  const creatorBought = creatorBuy > 0n;
  const creatorFirstBuy = creator ? firstBuy.get(creator) : undefined;
  const creatorTradedLaunch =
    creatorBought && creatorFirstBuy !== undefined && creatorFirstBuy <= launchBlock + 100 && creatorSell * 100n >= creatorBuy * 95n;

  let early = 0;
  for (const blk of firstBuy.values()) if (blk <= launchBlock + 400) early++;
  const earlyBuyerPct = firstBuy.size ? fmt((early / firstBuy.size) * 100) : 0;

  const maxSameBlockBuys = [...buyBlocks.values()].reduce((m, c) => Math.max(m, c), 0);
  const topIdenticalAmountCount = [...buyAmounts.values()].reduce((m, c) => Math.max(m, c), 0);

  // Nonce check on top-5 by volume (fresh-wallet proxy). Best effort.
  let freshTop5 = 0;
  try {
    const nonces = await Promise.all(
      ranked.slice(0, 5).map((w) => rpc<string>("eth_getTransactionCount", [w.a, "latest"], 8000).catch(() => "0x0")),
    );
    freshTop5 = nonces.filter((n) => parseInt(n, 16) <= 5).length;
  } catch {
    freshTop5 = 0;
  }

  const topWallets: WalletRow[] = ranked.slice(0, 10).map((w) => {
    const b = w.b;
    const s = w.s;
    return {
      address: w.a,
      buyTokens: Number(b) / 1e18,
      sellTokens: Number(s) / 1e18,
      buyCount: buyN.get(w.a) ?? 0,
      sellCount: sellN.get(w.a) ?? 0,
      firstBuyBlock: firstBuy.get(w.a) ?? null,
      volSharePct: totalVol > 0n ? fmt((Number(w.vol) / Number(totalVol)) * 100) : 0,
      roundTripped: b > 0n && s * 100n >= b * 95n,
    };
  });

  // First-buy timing buckets (blocks since launch)
  const bucketDefs: [number, number, string][] = [
    [0, 100, "0–100"],
    [100, 400, "100–400"],
    [400, 1000, "400–1k"],
    [1000, 5000, "1k–5k"],
    [5000, Infinity, "5k+"],
  ];
  const firstBuyBuckets = bucketDefs.map(([lo, hi, label]) => {
    let count = 0;
    for (const blk of firstBuy.values()) {
      const d = blk - launchBlock;
      if (d >= lo && d < hi) count++;
    }
    return { label, count };
  });

  // ---- Score: 0 = clean, 100 = bundled ----
  let score = 0;
  score += Math.min(20, top10ExPoolSharePct * 0.8);
  score += Math.min(20, top5VolSharePct * 0.4);
  score += Math.min(20, roundTripRatePct * 0.25);
  if (creatorTradedLaunch) score += 15;
  else if (creatorBought) score += 7;
  score += Math.min(10, earlyBuyerPct * 0.2);
  if (maxSameBlockBuys >= 8) score += 10;
  else if (maxSameBlockBuys >= 5) score += 6;
  else if (maxSameBlockBuys >= 3) score += 3;
  if (topIdenticalAmountCount >= 5) score += 5;
  else if (topIdenticalAmountCount >= 3) score += 3;
  score = Math.round(Math.min(100, score));

  const verdict: CheckResult["verdict"] = score < 30 ? "CLEAN" : score < 60 ? "WATCH" : "BUNDLED";

  const reasons: string[] = [];
  if (top5VolSharePct >= 40) reasons.push(`Top 5 wallets drove ${top5VolSharePct.toFixed(0)}% of all volume — flow is concentrated, not broad.`);
  if (roundTripRatePct >= 70) reasons.push(`${roundTripRatePct.toFixed(0)}% of buyers sold everything they bought — classic flip, nobody is holding.`);
  if (creatorTradedLaunch) reasons.push("The creator bought at the launch block and dumped it all.");
  else if (creatorBought) reasons.push("The creator traded their own launch.");
  if (earlyBuyerPct >= 40) reasons.push(`${earlyBuyerPct.toFixed(0)}% of buyers arrived in the first 400 blocks — scanner/bot flow.`);
  if (maxSameBlockBuys >= 5) reasons.push(`${maxSameBlockBuys} buys landed in a single block — coordinated entry.`);
  if (topIdenticalAmountCount >= 3) reasons.push(`The same buy size repeated ${topIdenticalAmountCount} times — scripted sizing.`);
  if (top10ExPoolSharePct >= 20) reasons.push(`Top 10 holders outside the pool own ${top10ExPoolSharePct.toFixed(1)}% of supply.`);
  if (freshTop5 >= 3) reasons.push(`${freshTop5} of the top 5 wallets by volume are fresh (nonce ≤ 5).`);
  if (reasons.length === 0) reasons.push("No strong bundle signal in the flow: volume is spread out, buyers are holding, no creator dump.");

  return {
    address,
    name: montra?.name ?? null,
    symbol: montra?.symbol ?? null,
    marketCapUsd: montra?.marketCapUsd ?? null,
    volume24hUsd: montra?.volume24hUsd ?? null,
    priceUsd: montra?.priceUsd ?? null,
    holdersMontra: montra?.holders ?? null,
    launchedAt: montra?.launchedAt ?? null,
    creator,
    metaSource,
    scannedBlocks: { from, to: latest, logs: logs.length },
    holdersNow,
    top10ExPoolSharePct,
    top5VolSharePct,
    top10VolSharePct,
    roundTripRatePct,
    buyers: buyVol.size,
    sellers: sellVol.size,
    creatorTradedLaunch,
    creatorBought,
    earlyBuyerPct,
    maxSameBlockBuys,
    topIdenticalAmountCount,
    freshTop5,
    topWallets,
    firstBuyBuckets,
    score,
    verdict,
    reasons,
  };
}
