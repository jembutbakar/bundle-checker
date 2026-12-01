"use client";

import { useEffect, useRef, useState } from "react";
import type { CheckResult } from "./lib/scan";

const SAMPLES = [
  { label: "LONGCAT", address: "0xbb5629257e6a28fe3dbd8f9eb032129fe238d7b6" },
  { label: "HYPEBALL", address: "0xe7d7fdac5f728a7bdfe7049a07dacebb2b33e8a1" },
  { label: "UNSEEN", address: "0x6d1523348ad84210ee51d08676618ff5dd2b2819" },
  { label: "SHOR", address: "0x1120487d1965631e4197a436943a597a237aac83" },
];

const SCAN_STEPS = [
  "Reading metadata — Montra, DexScreener, on-chain…",
  "Scanning Transfer logs from the launch block…",
  "Mapping holders and per-wallet volume…",
  "Scoring the flow…",
];

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const fmtUsd = (n: number | null) =>
  n == null ? "—" : "$" + Math.round(n).toLocaleString("en-US");
const fmtNum = (n: number) => n.toLocaleString("en-US");
const fmtCompact = (n: number) => {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return n.toFixed(2);
};
const age = (ts: number | null) => {
  if (!ts) return "—";
  const mins = Math.max(0, Math.floor((Date.now() - ts) / 60000));
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
};

interface FeedItem {
  address: string;
  name: string | null;
  symbol: string | null;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
  launchedAt: number | null;
}

function LiveFeed({ onCheck }: { onCheck: (address: string) => void }) {
  const [tab, setTab] = useState<"new" | "trending">("new");
  const [items, setItems] = useState<FeedItem[]>([]);
  const [source, setSource] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [flash, setFlash] = useState(false);
  const [, setTick] = useState(0);

  async function load(first = false, t: "new" | "trending" = tab) {
    if (first) setLoading(true);
    else setRefreshing(true);
    setError(false);
    try {
      const res = await fetch(`/api/feed?tab=${t}`);
      const j = (await res.json()) as { items?: FeedItem[]; source?: string };
      setItems(j.items ?? []);
      setSource(j.source ?? null);
      setLastUpdated(Date.now());
      setFlash(true);
      setTimeout(() => setFlash(false), 1500);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }
  useEffect(() => {
    load(true, tab);
  }, [tab]);
  // Real-time: re-fetch every 30s (server cache is 60s) + tick the
  // "updated Xs ago" label every 5s so the feed visibly stays live.
  useEffect(() => {
    const id = setInterval(() => load(false, tab), 30000);
    return () => clearInterval(id);
  }, [tab]);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 5000);
    return () => clearInterval(id);
  }, []);
  const secsAgo = lastUpdated ? Math.floor((Date.now() - lastUpdated) / 1000) : null;

  return (
    <section id="live" className="scroll-mt-24 border-t border-neutral-100 py-16">
      <Reveal>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="font-mono text-sm text-neutral-400">
              <span className="text-neutral-300">Live</span> on Elysium
            </p>
            <h2 className="mt-3 max-w-2xl text-4xl font-bold leading-tight tracking-tight sm:text-5xl">
              What&apos;s moving on Elysium.
            </h2>
            <p className="mt-3 max-w-xl text-lg leading-relaxed text-neutral-500">
              Newest launches and top 24h volume. Tap Check to run the full flow scan — same engine, same verdict.
            </p>
          </div>
          <button
            onClick={() => load(false, tab)}
            disabled={refreshing}
            className="rounded-full border border-neutral-300 px-4 py-2 text-sm font-semibold transition hover:border-black active:scale-[0.97] disabled:opacity-50"
          >
            {refreshing ? "Refreshing…" : "Refresh"}
          </button>
        </div>
        <div className="mt-6 flex gap-2">
          {(["new", "trending"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`rounded-full px-4 py-2 text-sm font-semibold transition active:scale-[0.97] ${
                tab === t ? "bg-black text-white" : "border border-neutral-300 text-neutral-600 hover:border-black"
              }`}
            >
              {t === "new" ? "New launches" : "Top 24h volume"}
            </button>
          ))}
        </div>
        {loading ? (
          <div className="mt-8 rounded-3xl border border-neutral-200 p-6 font-mono text-sm text-neutral-400">
            Loading fresh launches…
          </div>
        ) : error ? (
          <div className="mt-8 rounded-3xl border border-neutral-200 p-6 text-sm text-neutral-500">
            Feed is down right now — the checker above still works.
          </div>
        ) : items.length === 0 ? (
          <div className="mt-8 rounded-3xl border border-neutral-200 p-6 text-sm text-neutral-500">
            No fresh launches found — try Refresh.
          </div>
        ) : (
          <div className="mt-8 overflow-x-auto rounded-3xl border border-neutral-200">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-neutral-100 bg-neutral-50 font-mono text-[11px] uppercase tracking-wide text-neutral-400">
                  <th className="px-5 py-3 font-medium">Token</th>
                  <th className="px-5 py-3 font-medium">Market cap</th>
                  <th className="px-5 py-3 font-medium">24h vol</th>
                  <th className="px-5 py-3 font-medium">Launched</th>
                  <th className="px-5 py-3 font-medium" />
                </tr>
              </thead>
              <tbody>
                {items.map((it) => (
                  <tr key={it.address} className="border-b border-neutral-50 transition-colors last:border-0 hover:bg-neutral-50">
                    <td className="px-5 py-3">
                      <span className="font-bold">{it.name ?? "Unknown"}</span>{" "}
                      <span className="font-mono text-xs text-neutral-400">${it.symbol ?? "—"}</span>
                      <div className="font-mono text-[11px] text-neutral-400">{short(it.address)}</div>
                    </td>
                    <td className="px-5 py-3 font-mono text-xs">{fmtUsd(it.marketCapUsd)}</td>
                    <td className="px-5 py-3 font-mono text-xs">{fmtUsd(it.volume24hUsd)}</td>
                    <td className="px-5 py-3 font-mono text-xs">{age(it.launchedAt)}</td>
                    <td className="px-5 py-3 text-right">
                      <button
                        onClick={() => onCheck(it.address)}
                        className="rounded-full bg-black px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-neutral-800 active:scale-95"
                      >
                        Check →
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {source && (
          <p className="mt-3 flex items-center gap-2 font-mono text-xs text-neutral-400">
            <span className="relative flex h-2 w-2">
              {flash && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-500 opacity-75" />}
              <span className="relative inline-flex h-2 w-2 rounded-full bg-green-500" />
            </span>
            LIVE · Feed via {source === "montra" ? "Montra" : source === "geckoterminal" ? "GeckoTerminal" : "DexScreener"} · auto-refreshes every 30s
            {secsAgo != null && ` · updated ${secsAgo}s ago`}
          </p>
        )}
      </Reveal>
    </section>
  );
}

function Logo({ size = 36 }: { size?: number }) {
  return (
    <div
      className="flex items-center justify-center rounded-[10px] bg-[#ff2e88] shadow-[0_2px_10px_rgba(255,46,136,0.35)]"
      style={{ width: size, height: size }}
    >
      <div className="flex gap-[3px]">
        <div className="w-[3px] rounded-full bg-black" style={{ height: size * 0.42 }} />
        <div className="w-[3px] rounded-full bg-black" style={{ height: size * 0.42 }} />
      </div>
    </div>
  );
}

function VerdictBadge({ verdict, score }: { verdict: CheckResult["verdict"]; score: number }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const start = performance.now();
    const dur = 600;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / dur);
      setShown(Math.round(score * p));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [score]);
  const styles = {
    CLEAN: "bg-green-600 text-white",
    WATCH: "bg-amber-500 text-white",
    BUNDLED: "bg-red-600 text-white",
  } as const;
  const labels = {
    CLEAN: "CLEAN — no strong bundle signal",
    WATCH: "WATCH — some bundle smell",
    BUNDLED: "BUNDLED — treat as bundle",
  } as const;
  const gaugeColor = verdict === "CLEAN" ? "#16a34a" : verdict === "WATCH" ? "#f59e0b" : "#dc2626";
  const ARC = Math.PI * 80; // semicircle, r=80
  return (
    <div className="flex flex-col items-start gap-3">
      <span className={`rounded-full px-5 py-2 text-lg font-bold tracking-tight ${styles[verdict]}`}>
        {labels[verdict]}
      </span>
      <div className="w-full max-w-md">
        <div className="flex justify-between font-mono text-xs text-neutral-500">
          <span>bundle score</span>
          <span className="font-bold text-neutral-900">{shown} / 100</span>
        </div>
        <svg viewBox="0 0 200 112" className="mt-1 w-full">
          <path d="M 20 100 A 80 80 0 0 1 180 100" fill="none" stroke="#e5e5e5" strokeWidth="12" strokeLinecap="round" />
          <path
            d="M 20 100 A 80 80 0 0 1 180 100"
            fill="none"
            stroke={gaugeColor}
            strokeWidth="12"
            strokeLinecap="round"
            strokeDasharray={`${(ARC * shown) / 100} ${ARC}`}
            style={{ transition: "stroke-dasharray 0.6s ease-out" }}
          />
          <text x="100" y="90" textAnchor="middle" fontSize="36" fontWeight="700" fill="#171717" fontFamily="monospace">
            {shown}
          </text>
          <text x="100" y="108" textAnchor="middle" fontSize="11" fill="#a3a3a3" fontFamily="monospace">
            / 100
          </text>
        </svg>
        <div className="mt-1 flex justify-between font-mono text-[10px] text-neutral-400">
          <span>0 clean</span>
          <span>30 watch</span>
          <span>60 bundled</span>
        </div>
      </div>
    </div>
  );
}

function AnimatedNumber({ value, decimals = 0, suffix = "" }: { value: number; decimals?: number; suffix?: string }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const start = performance.now();
    const dur = 700;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      setShown(value * eased);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return (
    <>
      {shown.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}
      {suffix}
    </>
  );
}

function Reveal({ children, delay = 0, className = "" }: { children: React.ReactNode; delay?: number; className?: string }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          obs.disconnect();
        }
      },
      { threshold: 0.12 },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  return (
    <div ref={ref} style={{ transitionDelay: `${delay}ms` }} className={`reveal ${visible ? "reveal-visible" : ""} ${className}`}>
      {children}
    </div>
  );
}

function ScrollProgress() {
  const [w, setW] = useState(0);
  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const h = document.documentElement;
        const max = h.scrollHeight - h.clientHeight;
        setW(max > 0 ? (h.scrollTop / max) * 100 : 0);
      });
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(raf);
    };
  }, []);
  return <div className="fixed left-0 top-0 z-20 h-[2px] bg-[#ff2e88]" style={{ width: `${w}%` }} />;
}

function Metric({ label, value, sub, num, decimals = 0, suffix = "" }: { label: string; value?: string; sub?: string; num?: number; decimals?: number; suffix?: string }) {
  return (
    <div className="rounded-2xl border border-neutral-200 bg-white p-4 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_8px_24px_rgba(0,0,0,0.07)]">
      <div className="text-xs font-medium text-neutral-500">{label}</div>
      <div className="mt-1 font-mono text-2xl font-bold tracking-tight text-neutral-900">
        {num != null ? <AnimatedNumber value={num} decimals={decimals} suffix={suffix} /> : value}
      </div>
      {sub && <div className="mt-0.5 text-xs text-neutral-400">{sub}</div>}
    </div>
  );
}

function ResultCard({ r }: { r: CheckResult }) {
  const maxBucket = Math.max(...r.firstBuyBuckets.map((b) => b.count), 1);
  return (
    <div className="mt-8 overflow-hidden rounded-3xl border border-neutral-200 bg-white shadow-[0_8px_40px_rgba(0,0,0,0.06)]">
      <div className="border-b border-neutral-100 px-6 py-5 sm:px-8">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h3 className="text-2xl font-bold tracking-tight">
            {r.name ?? "Unknown token"} {r.symbol ? <span className="text-neutral-400">· ${r.symbol}</span> : null}
          </h3>
          <span className="font-mono text-xs text-neutral-400">{short(r.address)}</span>
          <CopyAddr address={r.address} />
        </div>
        <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 font-mono text-xs text-neutral-500">
          <span>MC {fmtUsd(r.marketCapUsd)}</span>
          <span>24h vol {fmtUsd(r.volume24hUsd)}</span>
          <span>{fmtNum(r.scannedBlocks.logs)} Transfer logs</span>
          <span>
            blocks {fmtNum(r.scannedBlocks.from)}–{fmtNum(r.scannedBlocks.to)}
          </span>
          {r.metaSource !== "montra" && <span className="text-amber-600">launch block estimated</span>}
        </div>
      </div>

      <div className="px-6 py-6 sm:px-8">
        <VerdictBadge verdict={r.verdict} score={r.score} />
        <ul className="mt-5 space-y-2">
          {r.reasons.map((reason) => (
            <li key={reason} className="flex gap-2 text-[15px] leading-relaxed text-neutral-700">
              <span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-[#ff2e88]" />
              {reason}
            </li>
          ))}
        </ul>
      </div>

      <div className="grid grid-cols-2 gap-3 px-6 pb-6 sm:grid-cols-3 sm:px-8">
        <Metric label="Holders now" num={r.holdersNow} sub={`Montra says ${r.holdersMontra ?? "—"}`} />
        <Metric label="Top 10 ex-pool" num={r.top10ExPoolSharePct} decimals={1} suffix="%" sub="of supply" />
        <Metric label="Top 5 volume share" num={r.top5VolSharePct} suffix="%" sub="of all flow" />
        <Metric label="Round-trip rate" num={r.roundTripRatePct} suffix="%" sub={`${r.buyers} buyers · ${r.sellers} sellers`} />
        <Metric label="Early buyers" num={r.earlyBuyerPct} suffix="%" sub="in first 400 blocks" />
        <Metric
          label="Creator"
          value={r.creatorTradedLaunch ? "DUMPED" : r.creatorBought ? "TRADED" : "CLEAN"}
          sub={r.creator ? `${short(r.creator)}${r.creatorSource === "onchain" ? " · inferred" : ""}` : "unknown"}
        />
      </div>

      <div className="border-t border-neutral-100 px-6 py-4 sm:px-8">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <span className="font-bold tracking-tight">Website</span>
          {r.website.url ? (
            <>
              <a
                href={r.website.url}
                target="_blank"
                rel="noreferrer"
                className="font-mono text-xs text-neutral-600 underline decoration-neutral-300 underline-offset-2 hover:text-black"
              >
                {r.website.url.replace(/^https?:\/\//, "").replace(/\/$/, "")}
              </a>
              {r.website.status === "live" ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-green-50 px-2 py-0.5 text-[11px] font-bold text-green-700">
                  <span className="h-1.5 w-1.5 rounded-full bg-green-500" /> loads
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-700">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-500" /> couldn&apos;t verify
                </span>
              )}
            </>
          ) : (
            <span className="text-sm text-neutral-500">No website linked — pure meme or unverified. Display only, never scored.</span>
          )}
        </div>
      </div>

      <div className="border-t border-neutral-100 px-6 py-6 sm:px-8">
        <h4 className="text-sm font-bold tracking-tight">Top wallets by volume</h4>
        <p className="mt-0.5 text-xs text-neutral-500">
          Buy + sell flow per wallet. A wallet that bought and sold ~everything is a flipper, not a holder.
        </p>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead>
              <tr className="border-b border-neutral-100 font-mono text-[11px] uppercase tracking-wide text-neutral-400">
                <th className="pb-2 font-medium">Wallet</th>
                <th className="pb-2 font-medium">Bought</th>
                <th className="pb-2 font-medium">Sold</th>
                <th className="pb-2 font-medium">Vol share</th>
                <th className="pb-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {r.topWallets.map((w) => (
                <tr key={w.address} className="border-b border-neutral-50 transition-colors last:border-0 hover:bg-neutral-50">
                  <td className="py-2.5 pr-2 font-mono text-xs">
                    {w.address === r.creator ? (
                      <span className="rounded bg-[#ff2e88]/10 px-1.5 py-0.5 font-bold text-[#ff2e88]">CREATOR</span>
                    ) : w.address === r.launchWhale ? (
                      <span className="rounded bg-red-50 px-1.5 py-0.5 font-bold text-red-600">WHALE</span>
                    ) : null}{" "}
                    {short(w.address)}
                  </td>
                  <td className="py-2.5 font-mono text-xs">{fmtNum(Math.round(w.buyTokens))}</td>
                  <td className="py-2.5 font-mono text-xs">{fmtNum(Math.round(w.sellTokens))}</td>
                  <td className="py-2.5 font-mono text-xs">{w.volSharePct.toFixed(1)}%</td>
                  <td className="py-2.5">
                    {w.roundTripped ? (
                      <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-600">flipped all</span>
                    ) : w.balanceTokens <= 0 && (w.buyTokens > 0 || w.sellTokens > 0) ? (
                      <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-600">sold all</span>
                    ) : w.sellTokens > 0 ? (
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-700">partially sold</span>
                    ) : (
                      <span className="rounded-full bg-green-50 px-2 py-0.5 text-[11px] font-bold text-green-700">holding</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="border-t border-neutral-100 px-6 py-6 sm:px-8">
        <h4 className="text-sm font-bold tracking-tight">Recent trades</h4>
        <p className="mt-0.5 text-xs text-neutral-500">
          Latest pool trades from the same Transfer logs. USD is an estimate at the current price.
        </p>
        {r.trades.length === 0 ? (
          <p className="mt-4 text-sm text-neutral-500">No pool trades in the scanned window.</p>
        ) : (
          <div className="mt-4 max-h-80 overflow-y-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="sticky top-0 bg-white">
                <tr className="border-b border-neutral-100 font-mono text-[11px] uppercase tracking-wide text-neutral-400">
                  <th className="pb-2 font-medium">Block</th>
                  <th className="pb-2 font-medium">Side</th>
                  <th className="pb-2 font-medium">Amount</th>
                  <th className="pb-2 font-medium">USD</th>
                  <th className="pb-2 font-medium">Wallet</th>
                  <th className="pb-2 font-medium">Signal</th>
                </tr>
              </thead>
              <tbody>
                {r.trades.map((t, i) => (
                  <tr key={`${t.block}-${i}`} className="border-b border-neutral-50 last:border-0 hover:bg-neutral-50">
                    <td className="py-2 pr-2 font-mono text-xs">{fmtNum(t.block)}</td>
                    <td className={`py-2 font-mono text-xs font-bold ${t.side === "BUY" ? "text-green-600" : "text-red-600"}`}>
                      {t.side}
                    </td>
                    <td className="py-2 font-mono text-xs">{fmtCompact(t.amountTokens)}</td>
                    <td className="py-2 font-mono text-xs">{t.usd != null ? `$${fmtCompact(t.usd)}` : "—"}</td>
                    <td className="py-2 font-mono text-xs">{short(t.wallet)}</td>
                    <td className="py-2">
                      {t.tag === "CREATOR" ? (
                        <span className="rounded bg-[#ff2e88]/10 px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#ff2e88]">CREATOR</span>
                      ) : t.tag === "FLIP-DUMP" ? (
                        <span className="rounded bg-red-50 px-1.5 py-0.5 font-mono text-[11px] font-bold text-red-600">FLIP-DUMP</span>
                      ) : (
                        <span className="text-neutral-300">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="border-t border-neutral-100 px-6 py-6 sm:px-8">
        <h4 className="text-sm font-bold tracking-tight">When buyers arrived</h4>
        <p className="mt-0.5 text-xs text-neutral-500">First buy per wallet, in blocks since launch. A wall on the left = scanner/bot flow.</p>
        <div className="mt-4 flex items-end gap-2">
          {r.firstBuyBuckets.map((b) => (
            <div key={b.label} className="flex flex-1 flex-col items-center gap-1.5">
              <span className="font-mono text-xs font-bold">{b.count}</span>
              <div
                className="w-full rounded-t-md bg-neutral-900"
                style={{ height: `${Math.max(6, (b.count / maxBucket) * 96)}px` }}
              />
              <span className="font-mono text-[10px] text-neutral-400">{b.label}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function CopyAddr({ address }: { address: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() => {
        navigator.clipboard?.writeText(address).catch(() => {});
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className="rounded-full border border-neutral-200 px-2.5 py-1 font-mono text-[11px] font-semibold text-neutral-500 transition hover:border-black hover:text-black active:scale-95"
    >
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

function CompareTable({ a, b }: { a: CheckResult; b: CheckResult }) {
  const name = (r: CheckResult) => (r.symbol ? `$${r.symbol}` : r.name ?? short(r.address));
  const diff = a.score - b.score;
  const winner = diff < 0 ? a : diff > 0 ? b : null;
  const creatorLabel = (r: CheckResult) => (r.creatorTradedLaunch ? "DUMPED" : r.creatorBought ? "TRADED" : "CLEAN");
  const creatorRank = (r: CheckResult) => (r.creatorTradedLaunch ? 0 : r.creatorBought ? 1 : 2);
  const rows: { label: string; av: string; bv: string; better: "a" | "b" | null }[] = [
    { label: "Bundle score", av: `${a.score} / 100`, bv: `${b.score} / 100`, better: a.score < b.score ? "a" : b.score < a.score ? "b" : null },
    { label: "Verdict", av: a.verdict, bv: b.verdict, better: a.score < b.score ? "a" : b.score < a.score ? "b" : null },
    { label: "Top 5 volume", av: `${a.top5VolSharePct.toFixed(0)}%`, bv: `${b.top5VolSharePct.toFixed(0)}%`, better: a.top5VolSharePct < b.top5VolSharePct ? "a" : b.top5VolSharePct < a.top5VolSharePct ? "b" : null },
    { label: "Round-trip rate", av: `${a.roundTripRatePct.toFixed(0)}%`, bv: `${b.roundTripRatePct.toFixed(0)}%`, better: a.roundTripRatePct < b.roundTripRatePct ? "a" : b.roundTripRatePct < a.roundTripRatePct ? "b" : null },
    { label: "Holders now", av: fmtNum(a.holdersNow), bv: fmtNum(b.holdersNow), better: a.holdersNow > b.holdersNow ? "a" : b.holdersNow > a.holdersNow ? "b" : null },
    { label: "Creator", av: creatorLabel(a), bv: creatorLabel(b), better: creatorRank(a) > creatorRank(b) ? "a" : creatorRank(b) > creatorRank(a) ? "b" : null },
  ];
  const cell = (v: string, better: boolean) =>
    better ? (
      <span className="rounded-full bg-green-50 px-2 py-0.5 font-mono text-xs font-bold text-green-700">{v}</span>
    ) : (
      <span className="font-mono text-xs text-neutral-700">{v}</span>
    );
  return (
    <div className="mt-5">
      <p className="text-sm font-semibold">
        {winner ? `${name(winner)} looks cleaner by ${Math.abs(diff)} points.` : "Same score — the flow reads the same either way."}
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[420px] text-left text-sm">
          <thead>
            <tr className="border-b border-neutral-100 font-mono text-[11px] uppercase tracking-wide text-neutral-400">
              <th className="pb-2 font-medium">Metric</th>
              <th className="pb-2 font-medium">{name(a)}</th>
              <th className="pb-2 font-medium">{name(b)}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-b border-neutral-50 last:border-0">
                <td className="py-2.5 pr-2 text-neutral-500">{r.label}</td>
                <td className="py-2.5">{cell(r.av, r.better === "a")}</td>
                <td className="py-2.5">{cell(r.bv, r.better === "b")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 font-mono text-[11px] text-neutral-400">Green = cleaner on that metric. Lower score, lower concentration, lower flip rate wins.</p>
    </div>
  );
}

export default function Home() {
  const [address, setAddress] = useState("");
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState(0);
  const [result, setResult] = useState<CheckResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [compareAddress, setCompareAddress] = useState("");
  const [compareResult, setCompareResult] = useState<CheckResult | null>(null);
  const [comparing, setComparing] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [recent, setRecent] = useState<{ address: string; name: string | null; symbol: string | null; verdict: CheckResult["verdict"]; score: number }[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  useEffect(() => {
    try {
      const raw = localStorage.getItem("bc-recent");
      if (raw) setRecent(JSON.parse(raw) as typeof recent);
    } catch {
      /* ignore */
    }
  }, []);

  // "/" focuses the checker input from anywhere on the page.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "/" && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function recordRecent(r: CheckResult) {
    const entry = { address: r.address, name: r.name, symbol: r.symbol, verdict: r.verdict, score: r.score };
    setRecent((prev) => {
      const next = [entry, ...prev.filter((x) => x.address !== r.address)].slice(0, 6);
      try {
        localStorage.setItem("bc-recent", JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }

  async function run(addr: string) {
    const a = addr.trim();
    if (!/^0x[0-9a-fA-F]{40}$/.test(a)) {
      setError("That doesn't look like a contract address (0x + 40 hex chars).");
      return;
    }
    setError(null);
    setResult(null);
    setLoading(true);
    setStep(0);
    timerRef.current = setInterval(() => setStep((s) => Math.min(s + 1, SCAN_STEPS.length - 1)), 3500);
    try {
      const res = await fetch("/api/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address: a }),
      });
      const j = (await res.json()) as CheckResult & { error?: string };
      if (!res.ok) throw new Error(j.error ?? "Scan failed");
      setResult(j);
      recordRecent(j);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Scan failed — the chain read timed out. Try again.");
    } finally {
      if (timerRef.current) clearInterval(timerRef.current);
      setLoading(false);
    }
  }

  async function runCompare(addr: string) {
    const a = addr.trim();
    if (!/^0x[0-9a-fA-F]{40}$/.test(a)) {
      setCompareError("That doesn't look like a contract address (0x + 40 hex chars).");
      return;
    }
    if (result && a.toLowerCase() === result.address) {
      setCompareError("That's the same token — pick a different one.");
      return;
    }
    setCompareError(null);
    setCompareResult(null);
    setComparing(true);
    try {
      const res = await fetch("/api/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address: a }),
      });
      const j = (await res.json()) as CheckResult & { error?: string };
      if (!res.ok) throw new Error(j.error ?? "Scan failed");
      setCompareResult(j);
    } catch (e) {
      setCompareError(e instanceof Error ? e.message : "Scan failed — the chain read timed out. Try again.");
    } finally {
      setComparing(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-white text-neutral-900">
      <ScrollProgress />
      {/* Nav */}
      <header className="sticky top-0 z-10 border-b border-neutral-100 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
          <a href="#" className="flex items-center gap-2.5">
            <Logo />
            <span className="text-lg font-bold tracking-tight">Bundle Checker</span>
          </a>
          <nav className="hidden items-center gap-7 text-sm font-medium text-neutral-500 md:flex">
            <a href="#live" className="hover:text-neutral-900">Live launches</a>
            <a href="#how" className="hover:text-neutral-900">How it works</a>
            <a href="#signals" className="hover:text-neutral-900">What we check</a>
          </nav>
          <a
            href="#check"
            className="rounded-full bg-black px-4 py-2 text-sm font-semibold text-white transition hover:bg-neutral-800 active:scale-[0.97]"
          >
            Check a coin
          </a>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-5">
        {/* Hero */}
        <section id="check" className="scroll-mt-24 pb-10 pt-16 text-center sm:pt-20">
          <Reveal>
            <span className="inline-flex items-center gap-2 rounded-full bg-neutral-100 px-3.5 py-1.5 text-xs font-semibold text-neutral-600">
              <span className="h-2 w-2 rounded-full bg-green-500" />
              Live on Elysium · reads the chain, not the timeline
            </span>
          </Reveal>
          <Reveal delay={80}>
            <h1 className="mx-auto mt-6 max-w-3xl text-5xl font-bold leading-[1.05] tracking-tight sm:text-6xl">
              Is this token bundled?
            </h1>
          </Reveal>
          <Reveal delay={160}>
            <p className="mx-auto mt-5 max-w-xl text-lg leading-relaxed text-neutral-500">
              Paste a contract address. We read every Transfer on Elysium and score the launch —
              holders, flow, and the creator&apos;s own trades.
            </p>
          </Reveal>

          {/* Checker card */}
          <Reveal delay={240}>
            <div className="dot-grid relative mx-auto mt-10 max-w-3xl rounded-3xl border border-neutral-200 p-3 shadow-[0_8px_40px_rgba(0,0,0,0.05)] sm:p-4">
              <div className="absolute -right-3 -top-5 rotate-6">
                <Logo size={44} />
              </div>
            <div className="rounded-2xl border border-neutral-200 bg-white p-5 text-left sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-bold tracking-tight">Paste a contract address</span>
                <span className="font-mono text-xs text-neutral-400">Elysium · chain 99901</span>
              </div>
              <div className="mt-4 flex flex-col gap-3 sm:flex-row">
                <input
                  ref={inputRef}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && !loading && run(address)}
                  placeholder="0x… — press / anywhere to focus"
                  spellCheck={false}
                  className="h-12 flex-1 rounded-full border border-neutral-300 bg-white px-5 font-mono text-sm outline-none placeholder:text-neutral-400 focus:border-black focus:ring-2 focus:ring-black/10"
                />
                <button
                  onClick={() => run(address)}
                  disabled={loading}
                  className="h-12 shrink-0 rounded-full bg-black px-7 text-sm font-semibold text-white transition hover:bg-neutral-800 active:scale-[0.97] disabled:opacity-50"
                >
                  {loading ? "Scanning…" : "Scan"}
                </button>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                <span className="text-neutral-400">Try one:</span>
                {SAMPLES.map((s) => (
                  <button
                    key={s.label}
                    onClick={() => {
                      setAddress(s.address);
                      run(s.address);
                    }}
                    className="rounded-full border border-neutral-200 bg-neutral-50 px-3 py-1 font-mono font-semibold text-neutral-700 transition hover:border-black hover:text-black active:scale-95"
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              {loading && (
                <div className="mt-5 flex items-center gap-3 rounded-2xl bg-neutral-50 px-4 py-3">
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-neutral-300 border-t-black" />
                  <span className="font-mono text-xs text-neutral-600">{SCAN_STEPS[step]}</span>
                </div>
              )}
              {error && (
                <div className="mt-5 rounded-2xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</div>
              )}
            </div>
            </div>
          </Reveal>

          {recent.length > 0 && (
            <div className="mx-auto mt-6 flex max-w-3xl flex-wrap items-center justify-center gap-2 text-xs">
              <span className="text-neutral-400">Recent:</span>
              {recent.map((s) => (
                <button
                  key={s.address}
                  onClick={() => {
                    setAddress(s.address);
                    run(s.address);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-3 py-1.5 font-mono font-semibold text-neutral-700 transition hover:border-black active:scale-95"
                >
                  {s.symbol ? `$${s.symbol}` : short(s.address)}
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold text-white ${
                      s.verdict === "CLEAN" ? "bg-green-600" : s.verdict === "WATCH" ? "bg-amber-500" : "bg-red-600"
                    }`}
                  >
                    {s.score}
                  </span>
                </button>
              ))}
            </div>
          )}

          {result && <ResultCard r={result} />}

          {result && (
            <div className="mx-auto mt-6 max-w-3xl rounded-3xl border border-neutral-200 bg-white p-5 text-left shadow-[0_8px_40px_rgba(0,0,0,0.05)] sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-bold tracking-tight">Compare with another token</span>
                <span className="font-mono text-xs text-neutral-400">same engine, side by side</span>
              </div>
              <div className="mt-4 flex flex-col gap-3 sm:flex-row">
                <input
                  value={compareAddress}
                  onChange={(e) => setCompareAddress(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && !comparing && runCompare(compareAddress)}
                  placeholder="0x…"
                  spellCheck={false}
                  className="h-12 flex-1 rounded-full border border-neutral-300 bg-white px-5 font-mono text-sm outline-none placeholder:text-neutral-400 focus:border-black focus:ring-2 focus:ring-black/10"
                />
                <button
                  onClick={() => runCompare(compareAddress)}
                  disabled={comparing}
                  className="h-12 shrink-0 rounded-full bg-black px-7 text-sm font-semibold text-white transition hover:bg-neutral-800 active:scale-[0.97] disabled:opacity-50"
                >
                  {comparing ? "Scanning…" : "Compare"}
                </button>
              </div>
              {compareError && (
                <div className="mt-4 rounded-2xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{compareError}</div>
              )}
              {compareResult && <CompareTable a={result} b={compareResult} />}
            </div>
          )}
        </section>

        <LiveFeed
          onCheck={(addr) => {
            setAddress(addr);
            run(addr);
            document.getElementById("check")?.scrollIntoView({ behavior: "smooth" });
          }}
        />

        {/* 01 How it works */}
        <section id="how" className="scroll-mt-24 border-t border-neutral-100 bg-[#faf8f5] py-20 rounded-3xl px-6 sm:px-10 my-8">
          <Reveal>
            <p className="font-mono text-sm text-neutral-400">
              <span className="text-neutral-300">01</span> How it works
            </p>
            <h2 className="mt-3 max-w-2xl text-4xl font-bold leading-tight tracking-tight sm:text-5xl">
              Paste the address. Read the flow.
            </h2>
          </Reveal>
          <Reveal delay={120}>
            <div className="mt-10 grid gap-4 md:grid-cols-3">
              {[
                { n: "1", title: "Paste the address", body: "Any token launched on Montra. We find its launch window from Montra or DexScreener metadata — or estimate it from the first Transfer on-chain when both are down." },
                { n: "2", title: "We read every Transfer", body: "Chunked eth_getLogs from the launch block to latest, straight from the Elysium RPC. Holder map, per-wallet volume, first-buy timing — all from raw logs." },
                { n: "3", title: "You get a verdict", body: "CLEAN, WATCH or BUNDLED, with a 0–100 score and the exact reasons. Every number on the page traces back to a log you can verify." },
              ].map((c) => (
                <div key={c.n} className="rounded-3xl border border-neutral-200 bg-white p-6 transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_12px_32px_rgba(0,0,0,0.08)]">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#ff2e88]/10 font-mono text-lg font-bold text-[#ff2e88]">
                  {c.n}
                </div>
                <h3 className="mt-4 text-xl font-bold tracking-tight">{c.title}</h3>
                <p className="mt-2 leading-relaxed text-neutral-500">{c.body}</p>
              </div>
            ))}
            </div>
          </Reveal>
        </section>

        {/* 02 What we check */}
        <section id="signals" className="scroll-mt-24 border-t border-neutral-100 py-20">
          <Reveal>
            <p className="font-mono text-sm text-neutral-400">
              <span className="text-neutral-300">02</span> What we check
            </p>
            <h2 className="mt-3 max-w-2xl text-4xl font-bold leading-tight tracking-tight sm:text-5xl">
              Eight signals. Zero vibes.
            </h2>
          </Reveal>
          <Reveal delay={120}>
            <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[
              { color: "bg-blue-500", title: "Top 10 ex-pool", weight: "20 pts", body: "Share of supply held by the 10 biggest wallets, pool excluded. A bundle hides in plain sight here." },
              { color: "bg-blue-500", title: "Top 5 volume share", weight: "20 pts", body: "How much of all buy + sell flow ran through just 5 wallets. Concentration is the bundle's fingerprint." },
              { color: "bg-teal-500", title: "Round-trip rate", weight: "20 pts", body: "Share of buyers who sold ~everything they bought. Real holders hold; flippers round-trip." },
              { color: "bg-red-500", title: "Creator launch trade", weight: "15 pts", body: "Did the creator buy at the launch block and dump it? The single most damning signal we found." },
              { color: "bg-red-500", title: "Launch-whale dump", weight: "7 pts", body: "A non-creator whale bought ≥1% of supply at the launch block and dumped it all. Same shape as a creator dump, weaker weight." },
              { color: "bg-amber-500", title: "Early-buyer burst", weight: "10 pts", body: "Share of buyers arriving in the first 400 blocks. A wall on the left means scanners and bots." },
              { color: "bg-neutral-900", title: "Same-block clusters", weight: "10 pts", body: "Most buys landing in one block. Coordinated wallets enter together." },
              { color: "bg-neutral-900", title: "Identical buy sizes", weight: "5 pts", body: "The same amount bought over and over. Humans vary; scripts don't." },
            ].map((c) => (
              <div key={c.title} className="rounded-3xl border border-neutral-200 bg-white p-6 transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_12px_32px_rgba(0,0,0,0.08)]">
                <div className={`h-2 w-10 rounded-full ${c.color}`} />
                <div className="mt-4 flex items-baseline justify-between gap-2">
                  <h3 className="text-lg font-bold tracking-tight">{c.title}</h3>
                  <span className="shrink-0 rounded-full bg-neutral-100 px-2 py-0.5 font-mono text-[11px] font-bold text-neutral-600">
                    {c.weight}
                  </span>
                </div>
                <p className="mt-2 text-[15px] leading-relaxed text-neutral-500">{c.body}</p>
              </div>
            ))}
            </div>
          </Reveal>
        </section>

        {/* Limits */}
        <section className="scroll-mt-24 border-t border-neutral-100 py-20">
          <Reveal>
            <div className="grid gap-10 lg:grid-cols-2 lg:items-start">
            <div>
              <p className="font-mono text-sm text-neutral-400">
                <span className="text-neutral-300">03</span> Limits
              </p>
              <h2 className="mt-3 max-w-2xl text-4xl font-bold leading-tight tracking-tight sm:text-5xl">
                What it can&apos;t see — yet.
              </h2>
              <ul className="mt-6 space-y-3 text-lg leading-relaxed text-neutral-500">
                <li className="flex gap-3"><span className="mt-[11px] h-1.5 w-1.5 shrink-0 rounded-full bg-[#ff2e88]" />Funding-source clustering — tracing where each top wallet got its first HYPE. That&apos;s v2.</li>
                <li className="flex gap-3"><span className="mt-[11px] h-1.5 w-1.5 shrink-0 rounded-full bg-[#ff2e88]" />Whether the project&apos;s app actually works beyond loading — we check the linked site loads, we don&apos;t audit the app.</li>
                <li className="flex gap-3"><span className="mt-[11px] h-1.5 w-1.5 shrink-0 rounded-full bg-[#ff2e88]" />Scores are evidence, not advice. A CLEAN score doesn&apos;t mean safe — it means no bundle signal in the flow.</li>
              </ul>
            </div>
            <div className="rounded-3xl border border-neutral-200 bg-white p-6 transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_12px_32px_rgba(0,0,0,0.08)] sm:p-8">
              <h3 className="text-lg font-bold tracking-tight">How to read the score</h3>
              <div className="mt-5 space-y-4">
                {[
                  { badge: "bg-green-600", range: "0 – 29", label: "CLEAN", body: "No strong bundle signal in the flow. Still do your own checks." },
                  { badge: "bg-amber-500", range: "30 – 59", label: "WATCH", body: "Some bundle smell — concentrated flow, flippers, or a creator trade." },
                  { badge: "bg-red-600", range: "60 – 100", label: "BUNDLED", body: "Treat as a bundle until the flow proves otherwise." },
                ].map((r) => (
                  <div key={r.label} className="flex gap-3">
                    <span className={`mt-0.5 h-6 shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold text-white ${r.badge}`}>{r.label}</span>
                    <div>
                      <div className="font-mono text-xs font-bold text-neutral-900">{r.range}</div>
                      <p className="mt-0.5 text-sm leading-relaxed text-neutral-500">{r.body}</p>
                    </div>
                  </div>
                ))}
              </div>
              <p className="mt-5 border-t border-neutral-100 pt-4 font-mono text-xs leading-relaxed text-neutral-400">
                Every point traces back to a Transfer log you can verify on the Elysium RPC.
              </p>
            </div>
            </div>
          </Reveal>
        </section>

        {/* Closing */}
        <section className="border-t border-neutral-100 py-20 text-center">
          <Reveal>
            <h2 className="mx-auto max-w-2xl text-4xl font-bold leading-tight tracking-tight sm:text-5xl">
              Before you ape the next launch, read its flow.
            </h2>
            <a
              href="#check"
              className="mt-8 inline-block rounded-full bg-black px-7 py-3.5 text-sm font-semibold text-white transition hover:bg-neutral-800 active:scale-[0.97]"
            >
              Check a coin
            </a>
          </Reveal>
        </section>
      </main>

      <footer className="border-t border-neutral-100">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-5 py-8 text-sm text-neutral-400 sm:flex-row sm:items-center sm:justify-between">
          <span>Bundle Checker — reads public on-chain data from Elysium. Not investment advice.</span>
          <span className="font-mono text-xs">RPC: rpc.elysium.kinetiq.xyz · Metadata: Montra + DexScreener + on-chain</span>
        </div>
      </footer>
    </div>
  );
}
