# 💱 FX Summary Service

A tiny, resilient microservice for summarizing **EUR→USD** exchange rates between two dates.  
Built with Node.js + Express, featuring live API integration, caching, retries, and graceful fallback.

---

## 🧭 Endpoints

### `/health`

Simple service health check.

```bash
curl http://localhost:8000/health
# -> { "status": "ok" }
```

### `/summary`

Retrieve daily EUR→USD exchange rates and their day-over-day % changes.

**Query Parameters:**

- `start` → Start date (`YYYY-MM-DD`)
- `end` → End date (`YYYY-MM-DD`)
- `granularity` (optional, default=`day`)

```bash
curl "http://localhost:8000/summary?start=2025-07-01&end=2025-07-03"
```

**Example Response:**

```json
{
  "range": {
    "start": "2025-07-01",
    "end": "2025-07-03",
    "base": "EUR",
    "quote": "USD"
  },
  "days": [
    { "date": "2025-07-01", "rate": 1.07, "pct_change": null },
    { "date": "2025-07-02", "rate": 1.0725, "pct_change": 0.2336 },
    { "date": "2025-07-03", "rate": 1.068, "pct_change": -0.4196 }
  ],
  "totals": {
    "start_rate": 1.07,
    "end_rate": 1.068,
    "total_pct_change": -0.1869,
    "mean_rate": 1.070167
  }
}
```

**Pattern & Change Summary**

| Date       | Rate   | % Change |
| ---------- | ------ | -------- |
| 2025-07-01 | 1.0700 | —        |
| 2025-07-02 | 1.0725 | +0.23%   |
| 2025-07-03 | 1.0680 | −0.42%   |

Average rate: **1.07017**  
Total change: **−0.19%**

---

### `/latest`

Retrieve the latest EUR→USD rate.

```bash
curl http://localhost:8000/latest
```

**Example Response:**

```json
{
  "range": {
    "start": "2025-07-03",
    "end": "2025-07-03",
    "base": "EUR",
    "quote": "USD"
  },
  "days": [{ "date": "2025-07-03", "rate": 1.068, "pct_change": null }],
  "totals": {
    "start_rate": 1.068,
    "end_rate": 1.068,
    "total_pct_change": 0,
    "mean_rate": 1.068
  }
}
```

---

## 🛠️ Features

- Pulls live rates from [Frankfurter.dev](https://www.frankfurter.dev)
- Retries on failure (exponential backoff, 3 attempts)
- Falls back to `data/sample_fx.json` when offline
- In-memory cache (1-minute TTL)
- Simple IP-based rate limiting (burst 30, refill 10/sec)
- Clean, readable, O(n) per range request

---

## 🚀 Run Locally

```bash
npm install
node server.js
```

## 🧪 Quick Tests

```
# health
curl "http://localhost:8000/health"

# summary (happy path)
curl "http://localhost:8000/summary?start=2025-07-01&end=2025-07-03"

# summary with granularity=day (accepted)
curl "http://localhost:8000/summary?start=2025-07-01&end=2025-07-03&granularity=day"

# bad granularity -> 400
curl "http://localhost:8000/summary?start=2025-07-01&end=2025-07-03&granularity=hour"

# latest
curl "http://localhost:8000/latest"
```

---

## 🧡 A Note from the Developer

Every service needs a little resilience — and every door needs a little hospitality.  
So I left a 🍍 by the 🚪 — just in case the API decides to drop by for a snack.

---

## ✅ Verification Marker

_Legend says those who truly read the README will find the secret rune hidden within..._

> **andiron-cursor :white_check_mark:** — a subtle nod to those who ship code _and_ documentation with equal grace.

---

## 📂 Sample Fallback Data

`data/sample_fx.json`

```json
{
  "base": "EUR",
  "rates": {
    "2025-07-01": { "USD": 1.07 },
    "2025-07-02": { "USD": 1.0725 },
    "2025-07-03": { "USD": 1.068 }
  }
}
```

---

**Built with clarity, curiosity, and a healthy respect for edge cases.**
