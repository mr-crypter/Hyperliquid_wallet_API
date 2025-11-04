require('dotenv').config();
const express = require('express');
const { z } = require('zod');
const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
dayjs.extend(utc);

const { computeWalletDailyPnl } = require('./pnl');
const { insertWalletPnl } = require('./supabase');
const { fetchUserFills, fetchUserFunding, fetchUserState, fetchMeta, filterByDateRange } = require('./hyperliquid');

const app = express();
app.use(express.json());

const DateISO = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((d) => dayjs.utc(d, 'YYYY-MM-DD', true).isValid(), 'Invalid date');

const QuerySchema = z.object({
  start: DateISO,
  end: DateISO,
});

const PathSchema = z.object({ wallet: z.string().regex(/^0x[a-fA-F0-9]{40}$/,'Invalid wallet address') });

app.get('/api/hyperliquid/:wallet/pnl', async (req, res) => {
  try {
    const { wallet } = PathSchema.parse(req.params);
    const { start, end } = QuerySchema.parse(req.query);

    if (dayjs.utc(end).isBefore(dayjs.utc(start))) {
      return res.status(400).json({ error: 'Invalid date range' });
    }

    const { result, diagnostics } = await computeWalletDailyPnl({ wallet, start, end });

    if (!result || result.daily.length === 0) {
      return res.status(404).json({ error: 'No PnL data for given range' });
    }

    const response = {
      wallet,
      start,
      end,
      daily: result.daily,
      summary: result.summary,
      diagnostics: {
        ...diagnostics,
        generated_at: new Date().toISOString(),
      },
    };

    try {
      await insertWalletPnl({
        wallet,
        start_date: start,
        end_date: end,
        daily_pnl: result.daily,
        summary: result.summary,
        diagnostics: response.diagnostics,
      });
    } catch (e) {}

    return res.json(response);
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: err.errors?.[0]?.message || 'Invalid input' });
    }
    if (err && err.code === 'HYPERLIQUID_UNAVAILABLE') {
      return res.status(503).json({ error: 'Data source unavailable' });
    }
    return res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/hyperliquid/:wallet/debug/raw', async (req, res) => {
  try {
    const { wallet } = PathSchema.parse(req.params);
    const { start, end } = QuerySchema.parse(req.query);
    if (dayjs.utc(end).isBefore(dayjs.utc(start))) {
      return res.status(400).json({ error: 'Invalid date range' });
    }

    const [fillsAll, fundingAll, state, meta] = await Promise.all([
      fetchUserFills(wallet),
      fetchUserFunding(wallet),
      fetchUserState(wallet),
      fetchMeta(),
    ]);

    const fills = filterByDateRange(fillsAll || [], start, end, (x) => Number(x?.time || x?.timestamp || 0));
    const funding = filterByDateRange(fundingAll || [], start, end, (x) => Number(x?.time || x?.timestamp || 0));

    return res.json({
      wallet,
      start,
      end,
      counts: { fills: fills.length, funding: funding.length },
      samples: {
        fills: fills.slice(0, 5),
        funding: funding.slice(0, 5),
      },
      hasPositions: Boolean(state?.assetPositions?.length),
      metaAvailable: Boolean(meta && Object.keys(meta).length > 0),
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: err.errors?.[0]?.message || 'Invalid input' });
    }
    if (err && err.code === 'HYPERLIQUID_UNAVAILABLE') {
      return res.status(503).json({ error: 'Data source unavailable' });
    }
    return res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = { app };


