/* eslint-disable no-console */
const axios = require('axios');

// Ensure server is started by requiring it
require('../src/server');

const BASE = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';

const WALLETS = [
  '0x5b5d51203a0f9079f8aeb098a6523a13f298c060',
  '0xb83de012dba672c76a7dbbbf3e459cb59d7d6e36',
  '0x9eec98d048d06d9cd75318fffa3f3960e081daab',
];

const DAY = '2025-11-04'; // example active day in recent samples

function expectPnlShape(resp) {
  expect(resp).toHaveProperty('wallet');
  expect(resp).toHaveProperty('start');
  expect(resp).toHaveProperty('end');
  expect(Array.isArray(resp.daily)).toBe(true);
  expect(resp).toHaveProperty('summary');
  expect(resp).toHaveProperty('diagnostics');
}

describe('HyperLiquid PnL API (integration)', () => {
  jest.setTimeout(120000);

  test.each(WALLETS)('pnl endpoint returns structured data for %s', async (wallet) => {
    const url = `${BASE}/api/hyperliquid/${wallet}/pnl?start=${DAY}&end=${DAY}`;
    let resp;
    try {
      resp = await axios.get(url, { timeout: 60000 });
    } catch (e) {
      // Accept 404 when no data for that day
      if (e.response && e.response.status === 404) {
        return;
      }
      // If HL unavailable, skip
      if (e.response && e.response.status === 503) {
        console.warn('Skipped due to data source unavailable');
        return;
      }
      throw e;
    }
    expect(resp.status).toBe(200);
    expectPnlShape(resp.data);
    expect(resp.data.wallet.toLowerCase()).toBe(wallet.toLowerCase());
  });

  test.each(WALLETS)('debug/raw endpoint returns counts for %s', async (wallet) => {
    const url = `${BASE}/api/hyperliquid/${wallet}/debug/raw?start=2024-01-01&end=2025-11-04`;
    let resp;
    try {
      resp = await axios.get(url, { timeout: 60000 });
    } catch (e) {
      if (e.response && e.response.status === 503) {
        console.warn('Skipped due to data source unavailable');
        return;
      }
      throw e;
    }
    expect(resp.status).toBe(200);
    expect(resp.data).toHaveProperty('counts');
    expect(typeof resp.data.counts.fills).toBe('number');
    expect(typeof resp.data.counts.funding).toBe('number');
  });
});


