const axios = require('axios');
const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
dayjs.extend(utc);

const INFO_URL = process.env.HYPERLIQUID_INFO_URL || 'https://api.hyperliquid.xyz/info';

let lastApiCallISO = null;

async function postInfo(body) {
  const maxAttempts = Number(process.env.HL_RETRY_ATTEMPTS || 3);
  const baseDelayMs = Number(process.env.HL_RETRY_BASE_MS || 400);
  let lastErr;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const { data } = await axios.post(INFO_URL, body, {
        timeout: Number(process.env.HL_TIMEOUT_MS || 20000),
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'HL-PnL-Service/1.0' },
        validateStatus: (s) => s >= 200 && s < 500, // treat 5xx as errors we handle
      });
      lastApiCallISO = new Date().toISOString();
      if (data == null) throw new Error('Empty response');
      if (data?.error) throw new Error(`HL error: ${data.error}`);
      return data;
    } catch (e) {
      lastErr = e;
      // only backoff on network/5xx
      const delay = baseDelayMs * Math.pow(2, attempt - 1);
      await new Promise((r) => setTimeout(r, delay));
    }
  }
  const err = new Error(`HyperLiquid API error: ${lastErr?.message || 'unknown'}`);
  err.code = 'HYPERLIQUID_UNAVAILABLE';
  throw err;
}

function toMs(dateStr) {
  return dayjs(dateStr).valueOf();
}

async function fetchUserFills(wallet) {
  const body = { type: 'userFills', user: wallet };
  const data = await postInfo(body);
  return Array.isArray(data) ? data : [];
}

async function fetchUserFunding(wallet) {
  const body = { type: 'fundingHistory', user: wallet };
  const data = await postInfo(body);
  return Array.isArray(data?.history) ? data.history : [];
}

async function fetchUserState(wallet) {
  const body = { type: 'userState', user: wallet };
  const data = await postInfo(body);
  return data || {};
}

async function fetchMeta() {
  const body = { type: 'metaAndAssetCtxs' };
  const data = await postInfo(body);
  return data || {};
}

function filterByDateRange(items, start, end, getTs) {
  const startMs = dayjs.utc(start).valueOf();
  const endMs = dayjs.utc(end).endOf('day').valueOf();
  return items.filter((x) => {
    const ts = getTs(x);
    return ts >= startMs && ts <= endMs;
  });
}

module.exports = {
  fetchUserFills,
  fetchUserFunding,
  fetchUserState,
  fetchMeta,
  filterByDateRange,
  getLastApiCall: () => lastApiCallISO,
};


