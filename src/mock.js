const dayjs = require('dayjs');

function toMs(dateStr, hour = 12) {
  return dayjs(dateStr).hour(hour).minute(0).second(0).valueOf();
}

function makeMockData(wallet, start, end) {
  const days = [];
  let d = dayjs(start);
  const e = dayjs(end);
  while (d.isBefore(e) || d.isSame(e, 'day')) {
    days.push(d.format('YYYY-MM-DD'));
    d = d.add(1, 'day');
  }

  const fills = days.map((ds, i) => ({
    time: toMs(ds, 13 + (i % 4)),
    coin: 'BTC',
    px: i === 0 ? 102 : 98,
    sz: 0.1,
    side: i % 2 === 0 ? 'B' : 'S',
    fee: i === 0 ? 2.1 : 1.0,
    closedPnl: i === 0 ? 120.5 : 0,
  }));

  const funding = days.map((ds, i) => ({
    time: toMs(ds, 23),
    funding: i === 0 ? -0.5 : -0.2,
  }));

  const userState = {
    marginSummary: { accountValue: 10000 },
    assetPositions: [
      { position: { asset: 'BTC', szi: 0.1, entryPx: 100 } },
    ],
  };

  const meta = {
    assetCtxs: [
      { asset: 'BTC', markPx: 99, indexPx: 99 },
    ],
  };

  return { fills, funding, userState, meta };
}

function makeFetchers(wallet, start, end) {
  const data = makeMockData(wallet, start, end);
  return {
    async fetchUserFills() { return data.fills; },
    async fetchUserFunding() { return data.funding; },
    async fetchUserState() { return data.userState; },
    async fetchMeta() { return data.meta; },
  };
}

module.exports = { makeFetchers };


