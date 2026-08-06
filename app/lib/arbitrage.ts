import type {
  ArbitrageOpportunity,
  MarketQuote,
  ScannerSettings,
  TrackedSymbol,
} from "./market-types";
import { TRACKED_SYMBOLS } from "./market-types";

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
        quote.bid > 0,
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
        const netSpreadPercent = buyCost ? (netProfit / buyCost) * 100 : 0;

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
          status: netProfit >= settings.minimumProfit ? "signal" : "watch",
        };

        if (!best || candidate.netProfit > best.netProfit) best = candidate;
      }
    }

    return best ?? unavailable(symbol);
  }).sort((a, b) => b.netProfit - a.netProfit);
}
