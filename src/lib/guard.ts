import { createHash, timingSafeEqual } from "node:crypto";

const WINDOW_MS = 60_000;
const DEFAULT_LIMIT_PER_MINUTE = 60;
const PRUNE_THRESHOLD = 5000;

const hits = new Map<string, number[]>();

function limitPerMinute(): number {
  const configured = Number(process.env.LLM_RATE_LIMIT_PER_MIN);
  return Number.isFinite(configured) && configured > 0 ? Math.floor(configured) : DEFAULT_LIMIT_PER_MINUTE;
}

function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || "unknown";
}

function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function prune(now: number) {
  if (hits.size < PRUNE_THRESHOLD) return;
  for (const [key, stamps] of hits) {
    if (stamps.length === 0 || stamps[stamps.length - 1] <= now - WINDOW_MS) hits.delete(key);
  }
}

function takeToken(key: string): number | null {
  const now = Date.now();
  prune(now);
  const stamps = (hits.get(key) ?? []).filter((t) => t > now - WINDOW_MS);
  if (stamps.length >= limitPerMinute()) {
    hits.set(key, stamps);
    return Math.max(1, Math.ceil((stamps[0] + WINDOW_MS - now) / 1000));
  }
  stamps.push(now);
  hits.set(key, stamps);
  return null;
}

function codeMatches(provided: string, expected: string): boolean {
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

export function guardRequest(request: Request): Response | null {
  if (!isSameOrigin(request)) {
    return Response.json({ error: "Cross-origin requests are not allowed." }, { status: 403 });
  }

  const retryAfter = takeToken(clientIp(request));
  if (retryAfter !== null) {
    return Response.json(
      { error: "Too many requests. Please slow down and retry shortly." },
      { status: 429, headers: { "Retry-After": String(retryAfter) } }
    );
  }

  const expectedCode = process.env.LLM_ACCESS_CODE?.trim();
  if (expectedCode) {
    const provided = request.headers.get("x-access-code")?.trim() ?? "";
    if (!provided || !codeMatches(provided, expectedCode)) {
      return Response.json({ error: "A valid access code is required." }, { status: 401 });
    }
  }

  return null;
}