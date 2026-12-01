import { NextResponse } from "next/server";
import { checkToken, type CheckResult } from "@/app/lib/scan";

export const maxDuration = 60;

// Best-effort in-memory cache: 5 min per token (serverless instances are
// ephemeral, so this only helps repeat checks hitting the same instance).
const cache = new Map<string, { at: number; data: CheckResult }>();
const TTL_MS = 5 * 60 * 1000;

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { address?: unknown };
    const address = typeof body.address === "string" ? body.address.trim() : "";
    if (!/^0x[0-9a-fA-F]{40}$/.test(address)) {
      return NextResponse.json({ error: "Invalid contract address" }, { status: 400 });
    }
    const key = address.toLowerCase();
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < TTL_MS) {
      return NextResponse.json({ ...hit.data, cached: true });
    }
    const data = await checkToken(address);
    cache.set(key, { at: Date.now(), data });
    return NextResponse.json({ ...data, cached: false });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Scan failed";
    const status = msg.includes("Invalid") ? 400 : 502;
    return NextResponse.json({ error: msg }, { status });
  }
}
