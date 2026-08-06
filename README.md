# Arbiter

Arbiter is a read-only Iranian crypto arbitrage scanner. It collects live
top-of-book prices, normalizes rial-denominated feeds to toman, caps candidate
routes by executable depth, and estimates net profit after configurable fees
and transfer reserves.

## Connected venues

- Nobitex: public v3 order books
- Wallex: public v2 depth feed
- Bitpin: public market catalogue and active orders
- Ramzinex: public pair catalogue and order books
- Aban Tether: connector status only until a documented executable public book
  is available

The tracked asset list is `USDT`, `BTC`, `USDC`, `ETH`, `SOL`, `XRP`, `ADA`,
`USD1`, `BNB`, and `GRVT`. A venue only contributes to a signal when it exposes
both an executable bid and ask for that asset.

## Run locally

Requires Node.js 22.13 or newer.

```bash
npm ci
npm run dev
```

Open `http://localhost:3000`.

## Verify

```bash
npm run lint
npm test
```

## Safety model

Arbiter generates signals only; it does not place orders or move funds. The
default calculation assumes balances are already available on both venues.
Before acting, confirm account-specific fees, minimum order sizes, wallet
maintenance, and a shared withdrawal network.
