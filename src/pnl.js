const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
dayjs.extend(utc);
const { z } = require('zod');
const {
  fetchUserFills,
  fetchUserFunding,
  fetchUserState,
  fetchMeta,
  filterByDateRange,
} = require('./hyperliquid');
const { getLastApiCall } = require('./hyperliquid');

const InputSchema = z.object({
  wallet: z.string().min(3),
  start: z.string(),
  end: z.string(),
});

function eachDate(start, end) {
  const days = [];
  let d = dayjs.utc(start);
  const e = dayjs.utc(end);
  while (d.isBefore(e) || d.isSame(e, 'day')) {
    days.push(d.utc().format('YYYY-MM-DD'));
    d = d.add(1, 'day');
  }
  return days;
}

function sum(arr) {
  return arr.reduce((a, b) => a + b, 0);
}

function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function groupByDate(items, getDate, pick) {
  const map = new Map();
  for (const it of items) {
    const date = dayjs.utc(getDate(it)).format('YYYY-MM-DD');
    const val = pick(it);
    map.set(date, (map.get(date) || 0) + val);
  }
  return map;
}

function buildDailyCloseMap(fills) {
  // Map of date -> symbol -> last trade price that day
  const byDate = new Map();
  for (const f of fills) {
    const ts = Number(f?.time || f?.timestamp || 0);
    const date = dayjs.utc(ts).format('YYYY-MM-DD');
    const sym = String(f?.coin || f?.asset || '').toUpperCase();
    if (!sym) continue;
    const px = Number(f?.px || f?.price || 0);
    if (!Number.isFinite(px) || px <= 0) continue;
    if (!byDate.has(date)) byDate.set(date, new Map());
    const map = byDate.get(date);
    map.set(sym, px); // last write wins (assuming fills are roughly chronological)
  }
  return byDate;
}

function calcUnrealizedFromState(userState, meta) {
  // Attempt to compute unrealized from positions and marks
  try {
    const positions = userState?.assetPositions || [];
    const symbolsToMark = new Map();
    for (const p of positions) {
      const sym = p?.position?.asset;
      if (!sym) continue;
      const sz = Number(p?.position?.szi || 0);
      if (sz === 0) continue;
      symbolsToMark.set(sym, true);
    }
    const assetCtxs = meta?.assetCtxs || [];
    let unreal = 0;
    for (const p of positions) {
      const sym = p?.position?.asset;
      const sz = Number(p?.position?.szi || 0);
      if (!sym || sz === 0) continue;
      const entry = Number(p?.position?.entryPx || 0);
      const ctx = assetCtxs.find((a) => a?.asset === sym) || {};
      const mark = Number(ctx?.markPx || ctx?.indexPx || entry);
      const delta = (mark - entry) * sz;
      unreal += delta;
    }
    return unreal;
  } catch (_) {
    return 0;
  }
}

async function computeWalletDailyPnl(params) {
  const { wallet, start, end } = InputSchema.parse(params);

  const diagnostics = { data_source: 'hyperliquid_api', notes: [] };

  const f = params.fetchers || {
    fetchUserFills,
    fetchUserFunding,
    fetchUserState,
    fetchMeta,
  };

  // Fetch data in parallel (using injected or real fetchers)
  const [fillsAll, fundingAll, userState, meta] = await Promise.all([
    f.fetchUserFills(wallet),
    f.fetchUserFunding(wallet),
    f.fetchUserState(wallet),
    f.fetchMeta(),
  ]);

  const fills = filterByDateRange(
    Array.isArray(fillsAll) ? fillsAll : [],
    start,
    end,
    (x) => Number(x?.time || x?.timestamp || 0)
  );

  const funding = filterByDateRange(
    Array.isArray(fundingAll) ? fundingAll : [],
    start,
    end,
    (x) => Number(x?.time || x?.timestamp || 0)
  );

  const feesByDay = groupByDate(
    fills,
    (x) => Number(x?.time || x?.timestamp || 0),
    (x) => Number(x?.fee || 0)
  );

  // Attempt to get realized pnl per fill if provided; otherwise 0
  const realizedByDay = groupByDate(
    fills,
    (x) => Number(x?.time || x?.timestamp || 0),
    (x) => Number(
      x?.realizedPnl ??
      x?.closedPnl ??
      x?.pnl ??
      0
    )
  );

  const fundingByDay = groupByDate(
    funding,
    (x) => Number(x?.time || x?.timestamp || 0),
    (x) => Number(x?.funding || x?.amount || 0)
  );

  const dates = eachDate(start, end);

  // Equity tracking (best-effort). Start at 0 unless provided by userState
  let equity = Number(userState?.marginSummary?.accountValue || 0);
  if (!Number.isFinite(equity) || equity === 0) diagnostics.notes.push('Equity baseline not available; using net PnL accumulation.');

  const daily = [];
  let totalRealized = 0;
  let totalUnrealized = 0;
  let totalFees = 0;
  let totalFunding = 0;

  const dailyClose = buildDailyCloseMap(fills);

  for (const d of dates) {
    // Unrealized via daily close proxy: per open position, use last trade px for that symbol on day d; fallback to current mark/index; compute (close - entry) * size
    let unrealized = 0;
    try {
      const positions = userState?.assetPositions || [];
      const closeMap = dailyClose.get(d) || new Map();
      const assetCtxs = meta?.assetCtxs || [];
      for (const p of positions) {
        const sym = p?.position?.asset;
        const sz = Number(p?.position?.szi || 0);
        if (!sym || sz === 0) continue;
        const entry = Number(p?.position?.entryPx || 0);
        let closePx = closeMap.get(String(sym).toUpperCase());
        if (!Number.isFinite(closePx)) {
          const ctx = assetCtxs.find((a) => a?.asset === sym) || {};
          closePx = Number(ctx?.markPx || ctx?.indexPx || entry);
        }
        unrealized += (closePx - entry) * sz;
      }
    } catch (_) {
      unrealized = 0;
    }

    const realized = Number(realizedByDay.get(d) || 0);
    const fees = Number(feesByDay.get(d) || 0);
    const fund = Number(fundingByDay.get(d) || 0);

    const net = realized + unrealized - fees + fund;

    if (!Number.isFinite(equity) || equity === 0) {
      equity = net + (daily.length ? daily[daily.length - 1].equity_usd : 0);
    } else {
      equity = equity + net;
    }

    const row = {
      date: d,
      realized_pnl_usd: round2(realized),
      unrealized_pnl_usd: round2(unrealized),
      fees_usd: round2(fees),
      funding_usd: round2(fund),
      net_pnl_usd: round2(net),
      equity_usd: round2(equity),
    };
    daily.push(row);

    totalRealized += realized;
    totalUnrealized += unrealized;
    totalFees += fees;
    totalFunding += fund;
  }

  const summary = {
    total_realized_usd: round2(totalRealized),
    total_unrealized_usd: round2(totalUnrealized),
    total_fees_usd: round2(totalFees),
    total_funding_usd: round2(totalFunding),
    net_pnl_usd: round2(totalRealized + totalUnrealized - totalFees + totalFunding),
  };

  diagnostics.last_api_call = getLastApiCall && getLastApiCall();
  return { result: { daily, summary }, diagnostics };
}

module.exports = { computeWalletDailyPnl };


