export const TRACKED_SYMBOLS = [
  "USDT",
  "BTC",
  "USDC",
  "ETH",
  "SOL",
  "XRP",
  "ADA",
  "USD1",
  "BNB",
  "GRVT",
] as const;

export const EXCHANGES = [
  "Nobitex",
  "Wallex",
  "Bitpin",
  "Ramzinex",
  "Aban Tether",
] as const;

export type TrackedSymbol = (typeof TRACKED_SYMBOLS)[number];
export type ExchangeName = (typeof EXCHANGES)[number];
export type HealthStatus = "live" | "limited" | "offline";

export type MarketQuote = {
  exchange: ExchangeName;
  symbol: TrackedSymbol;
  quoteCurrency: "IRT";
  bid: number;
  ask: number;
  bidQuantity: number | null;
  askQuantity: number | null;
  timestamp: number;
  indicative: boolean;
  source: string;
};

export type ExchangeHealth = {
  exchange: ExchangeName;
  status: HealthStatus;
  latencyMs: number | null;
  markets: number;
  message: string;
};

export type MarketDataResponse = {
  generatedAt: number;
  quoteCurrency: "IRT";
  quotes: MarketQuote[];
  health: ExchangeHealth[];
  warnings: string[];
};

export type ScannerSettings = {
  notional: number;
  takerFeePercent: number;
  transferReserve: number;
  minimumProfit: number;
};

export type ArbitrageOpportunity = {
  symbol: TrackedSymbol;
  buyExchange: ExchangeName | null;
  sellExchange: ExchangeName | null;
  buyPrice: number | null;
  sellPrice: number | null;
  quantity: number;
  executableNotional: number;
  grossSpreadPercent: number;
  netSpreadPercent: number;
  netProfit: number;
  status: "signal" | "watch" | "unavailable";
};
