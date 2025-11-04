## HyperLiquid Wallet Daily PnL API

Backend service to compute a wallet’s daily PnL on HyperLiquid over a date range.

### Tech
- Node.js + Express
- HyperLiquid public API

### Quick start (Docker preferred)

Docker
- Build: `docker build -t hl-pnl-api .`
- Run: `docker run --rm -p 3000:3000 --env-file .env hl-pnl-api`

Docker Compose
- Ensure `.env` exists (copy `env.example` → `.env` and fill values)
- Start: `docker compose up --build`

Local (Node)
1) Copy `env.example` → `.env` and fill values
2) Install: `npm install`
3) Dev: `npm run dev`
4) Prod: `npm start`

### Endpoints
- `GET /api/hyperliquid/:wallet/pnl?start=YYYY-MM-DD&end=YYYY-MM-DD`
- `GET /api/hyperliquid/:wallet/debug/raw?start=YYYY-MM-DD&end=YYYY-MM-DD`

Examples
- `GET http://localhost:3000/api/hyperliquid/0xb83de012dba672c76a7dbbbf3e459cb59d7d6e36/pnl?start=2025-11-04&end=2025-11-04`

### Notes
- This prototype uses best-effort estimation for unrealized PnL from current user state; historical snapshot is not available via public API.
- If HyperLiquid adds realized/unrealized breakdown per day, replace the estimator in `src/pnl.js`.

### Testing
- Run: `npm test` (integration tests hit live HyperLiquid)

### Postman
- Import: `postman/HyperLiquid_PnL.postman_collection.json`


