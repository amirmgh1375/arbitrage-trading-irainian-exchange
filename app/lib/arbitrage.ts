import type {
  ArbitrageOpportunity,
  MarketQuote,
  ScannerSettings,
  TrackedSymbol,
} from "./market-types.ts";
import { TRACKED_SYMBOLS } from "./market-types.ts";

// A very large cross-venue gap is almost always a unit mismatch, stale book,
// or a different asset sharing the same ticker. Never turn it into a signal.
export const MAX_REASONABLE_GROSS_SPREAD_PERCENT = 20;

const unavailable = (symbol: TrackedSymbol): ArbitrageOpportunity => ({
  symbol,
  buyExchange: null,
  sellExchange: null,
  buyPrice: null,
  sellPrice: null,
  quantity: 0,
  executableNotional: 0,
  grossSpreadPercent: 0,
  netSpreadPercent: 0,
  netProfit: 0,
  status: "unavailable",
});

export function calculateOpportunities(
  quotes: MarketQuote[],
  settings: ScannerSettings,
): ArbitrageOpportunity[] {
  const fee = settings.takerFeePercent / 100;

  return TRACKED_SYMBOLS.map((symbol) => {
    const books = quotes.filter(
      (quote) =>
        quote.symbol === symbol &&
        !quote.indicative &&
        Number.isFinite(quote.ask) &&
        Number.isFinite(quote.bid) &&
        quote.ask > 0 &&
        quote.bid > 0 &&
        quote.askQuantity !== null &&
        quote.bidQuantity !== null &&
        quote.askQuantity > 0 &&
        quote.bidQuantity > 0,
    );

    let best: ArbitrageOpportunity | null = null;

    for (const buy of books) {
      for (const sell of books) {
        if (buy.exchange === sell.exchange) continue;

        const requestedQuantity = settings.notional / buy.ask;
        const quantity = Math.max(
          0,
          Math.min(
            requestedQuantity,
            buy.askQuantity ?? requestedQuantity,
            sell.bidQuantity ?? requestedQuantity,
          ),
        );

        if (!quantity) continue;

        const baseCost = quantity * buy.ask;
        const buyCost = baseCost * (1 + fee);
        const sellProceeds = quantity * sell.bid * (1 - fee);
        const netProfit = sellProceeds - buyCost - settings.transferReserve;
        const grossSpreadPercent = ((sell.bid - buy.ask) / buy.ask) * 100;

        if (
          !Number.isFinite(grossSpreadPercent) ||
          Math.abs(grossSpreadPercent) > MAX_REASONABLE_GROSS_SPREAD_PERCENT
        ) {
          continue;
        }

        // ROI uses all capital consumed by the route, including the reserved
        // transfer cost. This keeps small executable books from showing
        // misleading multi-hundred-percent losses.
        const totalCapital = buyCost + settings.transferReserve;
        const netSpreadPercent = totalCapital
          ? (netProfit / totalCapital) * 100
          : 0;

        const candidate: ArbitrageOpportunity = {
          symbol,
          buyExchange: buy.exchange,
          sellExchange: sell.exchange,
          buyPrice: buy.ask,
          sellPrice: sell.bid,
          quantity,
          executableNotional: baseCost,
          grossSpreadPercent,
          netSpreadPercent,
          netProfit,
          status:
            grossSpreadPercent > 0 && netProfit >= settings.minimumProfit
              ? "signal"
              : "watch",
        };

        if (!best || candidate.netProfit > best.netProfit) best = candidate;
      }
    }

    return best ?? unavailable(symbol);
  }).sort((a, b) => {
    if (a.status === "unavailable" && b.status !== "unavailable") return 1;
    if (b.status === "unavailable" && a.status !== "unavailable") return -1;
    return b.netProfit - a.netProfit;
  });
}
