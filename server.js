// server.js
// Node 18+ (global fetch). CommonJS to avoid ESM config.
// npm i express

const express = require("express");
const fs = require("fs/promises");
const app = express();

const PORT = process.env.PORT || 8000;

/* ----------------------------- utils ----------------------------- */
const round = (x, d = 4) =>
  Number.isFinite(x) ? Number(Math.round(x * 10 ** d) / 10 ** d) : x;

const pct = (today, yday) => (yday ? round((today / yday - 1) * 100, 3) : null);

const isYmd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s);

/* ----------------------------- cache ----------------------------- */
// key -> { t: ms, ttl: ms, data }
const cache = new Map();
const getCache = (k) => {
  const v = cache.get(k);
  if (!v) return null;
  if (Date.now() - v.t > v.ttl) {
    cache.delete(k);
    return null;
  }
  return v.data;
};
const setCache = (k, data, ttlMs = 60_000) =>
  cache.set(k, { t: Date.now(), ttl: ttlMs, data });

/* --------------------------- rate limit -------------------------- */
// Simple token-bucket per IP: burst 30, refill 10 req/sec
const buckets = new Map(); // ip -> { tokens, ts }
const RATE = { capacity: 30, refillPerSec: 10 };
function rateLimit(req, res, next) {
  const ip =
    req.ip ||
    req.headers["x-forwarded-for"] ||
    req.socket.remoteAddress ||
    "anon";
  const now = Date.now();
  let b = buckets.get(ip);
  if (!b) b = { tokens: RATE.capacity, ts: now };
  const elapsed = (now - b.ts) / 1000;
  b.tokens = Math.min(RATE.capacity, b.tokens + elapsed * RATE.refillPerSec);
  b.ts = now;
  if (b.tokens < 1) return res.status(429).json({ error: "Too Many Requests" });
  b.tokens -= 1;
  buckets.set(ip, b);
  next();
}

// apply limiter to API routes
app.use(rateLimit);

/* ----------------------------- health ---------------------------- */
app.get("/health", (_req, res) => res.json({ status: "ok" }));

/* --------------------------- http helpers ------------------------ */
async function backoffFetch(url, { tries = 3, baseMs = 200 } = {}) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: { accept: "application/json" } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e) {
      lastErr = e;
      await new Promise((res) =>
        setTimeout(res, baseMs * 2 ** i + Math.random() * 50)
      );
    }
  }
  throw lastErr;
}

async function fetchRatesOrFallback(rangeUrl, fallbackPath) {
  const cached = getCache(rangeUrl);
  if (cached) return cached;

  try {
    const json = await backoffFetch(rangeUrl, { tries: 3, baseMs: 200 });
    setCache(rangeUrl, json, 60_000); // 1 minute TTL
    return json;
  } catch {
    // Local fallback (must exist)
    const raw = await fs.readFile(fallbackPath, "utf8");
    const json = JSON.parse(raw);
    setCache(rangeUrl, json, 5_000); // short TTL to avoid loops
    return json;
  }
}

/* ----------------------------- routes ---------------------------- */
// GET /summary?start=YYYY-MM-DD&end=YYYY-MM-DD[&granularity=day]
app.get("/summary", async (req, res) => {
  try {
    const { start, end, granularity = "day" } = req.query;
    if (!start || !end) {
      return res
        .status(400)
        .json({ error: "Missing 'start' or 'end' (YYYY-MM-DD)" });
    }
    if (!isYmd(start) || !isYmd(end)) {
      return res
        .status(400)
        .json({ error: "Invalid date format (YYYY-MM-DD)" });
    }
    if (granularity !== "day") {
      return res
        .status(400)
        .json({ error: "Only granularity=day is supported" });
    }

    // EUR -> USD fixed per spec
    const url = `https://api.frankfurter.dev/${start}..${end}?from=EUR&to=USD`;
    const json = await fetchRatesOrFallback(url, "data/sample_fx.json");

    // Frankfurter range format: { rates: { 'YYYY-MM-DD': { USD: rate }, ... }, base: 'EUR' }
    const dates = Object.keys(json.rates || {}).sort();
    if (!dates.length) {
      return res.json({
        range: { start, end, base: "EUR", quote: "USD" },
        days: [],
        totals: {
          start_rate: null,
          end_rate: null,
          total_pct_change: null,
          mean_rate: null,
        },
      });
    }

    const days = [];
    let sum = 0;
    let prev = null;
    for (const d of dates) {
      const rate = json.rates[d]?.USD;
      const change = prev ? pct(rate, prev) : null;
      days.push({ date: d, rate: round(rate, 4), pct_change: change });
      sum += rate;
      prev = rate;
    }

    const startRate = json.rates[dates[0]]?.USD ?? null;
    const endRate = json.rates[dates[dates.length - 1]]?.USD ?? null;
    const totalPct = startRate && endRate ? pct(endRate, startRate) : null;
    const meanRate = round(sum / dates.length, 6);

    return res.json({
      range: { start, end, base: "EUR", quote: "USD" },
      days,
      totals: {
        start_rate: round(startRate, 4),
        end_rate: round(endRate, 4),
        total_pct_change: totalPct,
        mean_rate: meanRate,
      },
    });
  } catch (e) {
    return res.status(500).json({ error: "Server error", detail: e?.message });
  }
});

// GET /latest — normalize to same response shape (one-day window)
app.get("/latest", async (_req, res) => {
  try {
    const url = `https://api.frankfurter.dev/latest?from=EUR&to=USD`;
    const json = await fetchRatesOrFallback(url, "data/sample_fx.json");
    const date = json?.date || new Date().toISOString().slice(0, 10);
    const rate = json?.rates?.USD;

    return res.json({
      range: { start: date, end: date, base: "EUR", quote: "USD" },
      days: [{ date, rate: round(rate, 4), pct_change: null }],
      totals: {
        start_rate: round(rate, 4),
        end_rate: round(rate, 4),
        total_pct_change: 0,
        mean_rate: round(rate, 4),
      },
    });
  } catch (e) {
    return res.status(500).json({ error: "Server error", detail: e?.message });
  }
});

/* --------------------------- error hooks ------------------------- */
process.on("uncaughtException", (err) => {
  console.error("uncaughtException:", err);
});
process.on("unhandledRejection", (reason) => {
  console.error("unhandledRejection:", reason);
});

/* ----------------------------- start ----------------------------- */
app.listen(PORT, () => {
  console.log(`FX summary service listening on http://localhost:${PORT}`);
});
