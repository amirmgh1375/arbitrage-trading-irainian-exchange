"use client";

import { useEffect, useMemo, useState } from "react";
import { calculateOpportunities } from "../lib/arbitrage";
import {
  EXCHANGES,
  TRACKED_SYMBOLS,
  type ArbitrageOpportunity,
  type MarketDataResponse,
  type ScannerSettings,
  type TrackedSymbol,
} from "../lib/market-types";

const STARTING_SETTINGS: ScannerSettings = {
  notional: 100_000_000,
  takerFeePercent: 0.25,
  transferReserve: 250_000,
  minimumProfit: 500_000,
};

const ASSET_COLORS: Record<TrackedSymbol, string> = {
  USDT: "#26a17b",
  BTC: "#f59e0b",
  USDC: "#2775ca",
  ETH: "#7777ee",
  SOL: "#14f195",
  XRP: "#7f8c9a",
  ADA: "#2a6edb",
  USD1: "#d9b45f",
  BNB: "#f3ba2f",
  GRVT: "#fd5f87",
};

const DEMO_DATA: MarketDataResponse = {
  generatedAt: Date.now(),
  quoteCurrency: "IRT",
  quotes: [],
  health: EXCHANGES.map((exchange) => ({
    exchange,
    status: "offline",
    latencyMs: null,
    markets: 0,
    message: "Connecting…",
  })),
  warnings: [],
};

function toman(value: number | null, compact = false): string {
  if (value === null || !Number.isFinite(value)) return "—";
  if (compact) {
    return new Intl.NumberFormat("en", {
      notation: "compact",
      maximumFractionDigits: 2,
    }).format(value);
  }
  return new Intl.NumberFormat("en", { maximumFractionDigits: 0 }).format(value);
}

function percent(value: number): string {
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}%`;
}

function shortTime(timestamp: number): string {
  return new Intl.DateTimeFormat("en", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(new Date(timestamp));
}

function AssetMark({ symbol }: { symbol: TrackedSymbol }) {
  return (
    <span
      className="asset-mark"
      style={{ "--asset-color": ASSET_COLORS[symbol] } as React.CSSProperties}
      aria-hidden="true"
    >
      {symbol.slice(0, 1)}
    </span>
  );
}

function StatusDot({ status }: { status: "live" | "limited" | "offline" }) {
  return <span className={`status-dot status-dot--${status}`} aria-hidden="true" />;
}

function OpportunityRow({ opportunity }: { opportunity: ArbitrageOpportunity }) {
  const positive = opportunity.netProfit > 0;

  return (
    <tr>
      <td>
        <div className="asset-cell">
          <AssetMark symbol={opportunity.symbol} />
          <div>
            <strong>{opportunity.symbol}</strong>
            <span>/ Toman</span>
          </div>
        </div>
      </td>
      <td>
        {opportunity.buyExchange ? (
          <div className="venue-price">
            <strong>{opportunity.buyExchange}</strong>
            <span>{toman(opportunity.buyPrice)}</span>
          </div>
        ) : (
          <span className="muted">Not enough venues</span>
        )}
      </td>
      <td className="route-cell" aria-label="Trade route">
        <span className="route-line">→</span>
      </td>
      <td>
        {opportunity.sellExchange ? (
          <div className="venue-price">
            <strong>{opportunity.sellExchange}</strong>
            <span>{toman(opportunity.sellPrice)}</span>
          </div>
        ) : (
          <span className="muted">—</span>
        )}
      </td>
      <td>
        <span className={opportunity.grossSpreadPercent > 0 ? "positive" : "muted"}>
          {opportunity.status === "unavailable"
            ? "—"
            : percent(opportunity.grossSpreadPercent)}
        </span>
      </td>
      <td>
        <div className="profit-cell">
          <strong className={positive ? "positive" : "negative"}>
            {opportunity.status === "unavailable"
              ? "—"
              : `${positive ? "+" : ""}${toman(opportunity.netProfit)}`}
          </strong>
          <span>{opportunity.status === "unavailable" ? "" : `Net ROI ${percent(opportunity.netSpreadPercent)}`}</span>
        </div>
      </td>
      <td>
        <span className={`signal-pill signal-pill--${opportunity.status}`}>
          {opportunity.status === "signal"
            ? "Signal"
            : opportunity.status === "watch"
              ? "Watch"
              : "No market"}
        </span>
      </td>
    </tr>
  );
}

function SettingField({
  label,
  value,
  suffix,
  onChange,
  step = 1,
}: {
  label: string;
  value: number;
  suffix: string;
  onChange: (value: number) => void;
  step?: number;
}) {
  return (
    <label className="setting-field">
      <span>{label}</span>
      <div>
        <input
          type="number"
          min="0"
          step={step}
          value={value}
          onChange={(event) => onChange(Math.max(0, Number(event.target.value) || 0))}
        />
        <small>{suffix}</small>
      </div>
    </label>
  );
}

export function ArbitrageDashboard() {
  const [data, setData] = useState<MarketDataResponse>(DEMO_DATA);
  const [settings, setSettings] = useState<ScannerSettings>(STARTING_SETTINGS);
  const [selectedSymbol, setSelectedSymbol] = useState<TrackedSymbol | "ALL">("ALL");
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isStale, setIsStale] = useState(false);
  const [refreshSeconds, setRefreshSeconds] = useState(15);

  async function loadData(background = false) {
    if (background) setIsRefreshing(true);
    else setIsLoading(true);
    try {
      const response = await fetch("/api/market-data", { cache: "no-store" });
      if (!response.ok) throw new Error(`Market scan failed (${response.status})`);
      const payload = (await response.json()) as MarketDataResponse;
      setData(payload);
      setError(null);
      setIsStale(false);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Market feeds are unavailable");
      setIsStale(true);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => void loadData());
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const interval = window.setInterval(() => void loadData(true), refreshSeconds * 1_000);
    return () => window.clearInterval(interval);
  }, [refreshSeconds]);

  const opportunities = useMemo(
    () => calculateOpportunities(data.quotes, settings),
    [data.quotes, settings],
  );
  const visibleOpportunities = opportunities.filter(
    (opportunity) => selectedSymbol === "ALL" || opportunity.symbol === selectedSymbol,
  );
  const best = opportunities.find((opportunity) => opportunity.status !== "unavailable");
  const signalCount = opportunities.filter((opportunity) => opportunity.status === "signal").length;
  const liveExchanges = data.health.filter((item) => item.status === "live").length;
  const executableMarkets = data.quotes.filter((quote) => !quote.indicative).length;

  const priceMatrix = TRACKED_SYMBOLS.map((symbol) => ({
    symbol,
    quotes: EXCHANGES.map((exchange) =>
      data.quotes.find((quote) => quote.symbol === symbol && quote.exchange === exchange),
    ),
  }));

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#top" aria-label="Arbiter home">
          <span className="brand-mark">A</span>
          <span className="brand-name">arbiter</span>
        </a>

        <nav aria-label="Primary navigation">
          <a className="nav-item nav-item--active" href="#signals">
            <span>⌁</span> Monitor
          </a>
          <a className="nav-item" href="#signals">
            <span>↗</span> Signals
            <small>{signalCount}</small>
          </a>
          <a className="nav-item" href="#exchanges">
            <span>◎</span> Exchanges
          </a>
          <a className="nav-item" href="#settings">
            <span>⌘</span> Rules
          </a>
        </nav>

        <div className="sidebar-foot">
          <div className="system-status">
            <span className={liveExchanges ? "pulse-dot" : "pulse-dot pulse-dot--offline"} />
            <div>
              <strong>{liveExchanges}/{EXCHANGES.length} feeds</strong>
              <span>Read-only scanner</span>
            </div>
          </div>
          <p>v0.1 market preview</p>
        </div>
      </aside>

      <section className="workspace" id="top">
        <header className="topbar">
          <div>
            <span className="eyebrow">MARKET PULSE / TEHRAN</span>
            <h1>Arbitrage desk</h1>
          </div>
          <div className="topbar-actions">
            <div className={`feed-badge ${isStale ? "feed-badge--stale" : ""}`}>
              <span />
              {isRefreshing ? "Scanning" : isStale ? "Stale feed" : "Live order books"}
            </div>
            <button className="icon-button" type="button" onClick={() => void loadData(true)} aria-label="Refresh market data">
              ↻
            </button>
            <div className="avatar" aria-label="Operator profile">OP</div>
          </div>
        </header>

        {error && (
          <div className="error-banner" role="alert">
            <span>!</span>
            <p><strong>Live scan interrupted.</strong> {error}. Existing data remains visible.</p>
            <button type="button" onClick={() => void loadData()}>Retry</button>
          </div>
        )}

        <section className="metrics" aria-label="Scanner overview">
          <article className="metric metric--primary">
            <span className="metric-label">Best estimated net ROI</span>
            <strong>{best ? percent(best.netSpreadPercent) : "—"}</strong>
            <p>{best?.buyExchange && best?.sellExchange ? `${best.symbol} · ${best.buyExchange} → ${best.sellExchange}` : "Waiting for two executable venues"}</p>
            <div className="spark-bars" aria-hidden="true">
              {[32, 48, 42, 66, 58, 80, 72, 92, 84, 100].map((height, index) => (
                <span key={index} style={{ height: `${height}%` }} />
              ))}
            </div>
          </article>
          <article className="metric">
            <span className="metric-label">Actionable signals</span>
            <strong>{signalCount}</strong>
            <p>Above {toman(settings.minimumProfit, true)} toman net</p>
            <span className="metric-glyph positive">↗</span>
          </article>
          <article className="metric">
            <span className="metric-label">Market coverage</span>
            <strong>{executableMarkets}</strong>
            <p>Executable symbol / venue books</p>
            <span className="metric-glyph">◫</span>
          </article>
          <article className="metric">
            <span className="metric-label">Last full scan</span>
            <strong className="metric-time">{shortTime(data.generatedAt)}</strong>
            <p>Refreshes every {refreshSeconds} seconds</p>
            <span className="metric-glyph">◷</span>
          </article>
        </section>

        <div className="dashboard-grid">
          <section className="panel signals-panel" id="signals">
            <div className="panel-head">
              <div>
                <span className="eyebrow">EXECUTION VIEW</span>
                <h2>Opportunity board</h2>
                <p>Net result subtracts both taker fees and the transfer reserve. ROI uses total capital committed.</p>
              </div>
              <div className="panel-actions">
                <select value={refreshSeconds} onChange={(event) => setRefreshSeconds(Number(event.target.value))} aria-label="Refresh interval">
                  <option value={10}>10 sec</option>
                  <option value={15}>15 sec</option>
                  <option value={30}>30 sec</option>
                  <option value={60}>60 sec</option>
                </select>
                <button type="button" className="outline-button" onClick={() => void loadData(true)}>
                  {isRefreshing ? "Scanning…" : "Run scan"}
                </button>
              </div>
            </div>

            <div className="asset-filter" aria-label="Filter opportunities by asset">
              <button className={selectedSymbol === "ALL" ? "active" : ""} onClick={() => setSelectedSymbol("ALL")} type="button">All assets</button>
              {TRACKED_SYMBOLS.map((symbol) => (
                <button className={selectedSymbol === symbol ? "active" : ""} onClick={() => setSelectedSymbol(symbol)} type="button" key={symbol}>{symbol}</button>
              ))}
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Market</th>
                    <th>Buy ask</th>
                    <th aria-label="Route" />
                    <th>Sell bid</th>
                    <th>Gross</th>
                    <th title="Sell proceeds minus purchase cost, two taker fees, and transfer reserve">Est. net result</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleOpportunities.map((opportunity) => (
                    <OpportunityRow opportunity={opportunity} key={opportunity.symbol} />
                  ))}
                </tbody>
              </table>
            </div>
            {isLoading && <div className="loading-cover"><span />Connecting to exchange feeds…</div>}
          </section>

          <aside className="right-rail">
            <section className="panel focus-card">
              <div className="focus-topline">
                <span>TOP ROUTE</span>
                <span className={`signal-pill signal-pill--${best?.status ?? "unavailable"}`}>
                  {best?.status === "signal" ? "Signal" : best?.status === "watch" ? "Watch only" : "No route"}
                </span>
              </div>
              {best?.buyExchange && best.sellExchange ? (
                <>
                  <div className="focus-asset">
                    <AssetMark symbol={best.symbol} />
                    <div><strong>{best.symbol}</strong><span>Cross-exchange spot</span></div>
                    <div className="focus-return">
                      <span>NET ROI</span>
                      <strong className={best.netProfit > 0 ? "positive" : "negative"}>{percent(best.netSpreadPercent)}</strong>
                    </div>
                  </div>
                  <div className="trade-route">
                    <div><span>BUY ON</span><strong>{best.buyExchange}</strong><small>{toman(best.buyPrice)} T</small></div>
                    <span className="trade-arrow">→</span>
                    <div><span>SELL ON</span><strong>{best.sellExchange}</strong><small>{toman(best.sellPrice)} T</small></div>
                  </div>
                  <div className="focus-profit">
                    <span>Estimated net result</span>
                    <strong>{best.netProfit > 0 ? "+" : ""}{toman(best.netProfit)} <small>T</small></strong>
                    <p>Executable purchase: {toman(best.executableNotional, true)} toman · fees and reserve included</p>
                  </div>
                </>
              ) : (
                <div className="empty-focus">
                  <span>⌁</span>
                  <strong>Building the route</strong>
                  <p>Two live order books are required before a signal can be evaluated.</p>
                </div>
              )}
              <div className="safety-note"><span>i</span><p>Signals do not place orders. Confirm balances and withdrawal status before acting.</p></div>
            </section>

            <section className="panel exchange-health" id="exchanges">
              <div className="section-title"><h3>Exchange health</h3><span>{liveExchanges} live</span></div>
              <div className="health-list">
                {data.health.map((item) => (
                  <div className="health-row" key={item.exchange} title={item.message}>
                    <StatusDot status={item.status} />
                    <div><strong>{item.exchange}</strong><span>{item.markets} markets</span></div>
                    <span>{item.latencyMs === null ? "—" : `${item.latencyMs} ms`}</span>
                  </div>
                ))}
              </div>
            </section>
          </aside>
        </div>

        <section className="lower-grid">
          <section className="panel matrix-panel">
            <div className="panel-head compact">
              <div><span className="eyebrow">PRICE DISCOVERY</span><h2>Venue matrix</h2></div>
              <div className="legend"><span><i className="legend-live" /> Order book</span><span><i className="legend-indicative" /> Indicative</span></div>
            </div>
            <div className="matrix-wrap">
              <table className="matrix-table">
                <thead><tr><th>Asset</th>{EXCHANGES.map((exchange) => <th key={exchange}>{exchange}</th>)}</tr></thead>
                <tbody>
                  {priceMatrix.map((row) => (
                    <tr key={row.symbol}>
                      <td><AssetMark symbol={row.symbol} /><strong>{row.symbol}</strong></td>
                      {row.quotes.map((quote, index) => (
                        <td key={EXCHANGES[index]}>
                          {quote ? <><strong>{toman((quote.bid + quote.ask) / 2, true)}</strong><span className={quote.indicative ? "indicative" : "book"}>{quote.indicative ? "reference" : "bid / ask"}</span></> : <span className="muted">Not listed</span>}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel settings-panel" id="settings">
            <div className="panel-head compact">
              <div><span className="eyebrow">SIGNAL RULES</span><h2>Cost model</h2></div>
              <button type="button" className="text-button" onClick={() => setSettings(STARTING_SETTINGS)}>Reset</button>
            </div>
            <div className="settings-grid">
              <SettingField label="Target notional" value={settings.notional} suffix="Toman" step={1_000_000} onChange={(notional) => setSettings((current) => ({ ...current, notional }))} />
              <SettingField label="Taker fee / side" value={settings.takerFeePercent} suffix="Percent" step={0.01} onChange={(takerFeePercent) => setSettings((current) => ({ ...current, takerFeePercent }))} />
              <SettingField label="Transfer reserve" value={settings.transferReserve} suffix="Toman" step={50_000} onChange={(transferReserve) => setSettings((current) => ({ ...current, transferReserve }))} />
              <SettingField label="Minimum net profit" value={settings.minimumProfit} suffix="Toman" step={100_000} onChange={(minimumProfit) => setSettings((current) => ({ ...current, minimumProfit }))} />
            </div>
            <div className="formula-note">
              <span>NET</span>
              <p>Sell proceeds − buy cost − both taker fees − transfer reserve. Top-of-book quantity caps executable size.</p>
            </div>
          </section>
        </section>

        <footer>
          <p>Arbiter is a market-data tool, not financial advice. Price gaps can disappear before both legs execute.</p>
          <span>Data normalized to Toman (IRT)</span>
        </footer>
      </section>
    </main>
  );
}
