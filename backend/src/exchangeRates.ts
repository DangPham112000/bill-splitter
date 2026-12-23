import { ExchangeRatesModel } from './models/index.js';

/**
 * Daily exchange rates (DAN-111), used to estimate what an expense paid in another currency costs
 * until someone enters the exact amount. From open.er-api.com: free, no key, lists VND, updated
 * once a day. Its terms ask for a link to exchangerate-api.com where the rates are shown.
 */

const ratesUrl = () => process.env.EXCHANGE_RATES_URL || 'https://open.er-api.com/v6/latest/USD';

const BASE = 'USD';
const TIMEOUT_MS = 5000;
/** After a failed fetch, keep using what we have this long before trying again. */
const RETRY_MS = 10 * 60 * 1000;

interface Rates {
  rates: Map<string, number>;
  publishedAt: Date;
  nextUpdateAt: Date;
}

export interface ExchangeRate {
  /** Major units of `to` per one major unit of `from`. */
  rate: number;
  /** When the rate was published. */
  date: Date;
}

let cached: Rates | null = null;
let retryAt = 0;
let refreshing: Promise<void> | null = null;

const isFresh = (rates: Rates | null) =>
  Boolean(rates && rates.nextUpdateAt.getTime() > Date.now());

async function fetchRates(): Promise<Rates> {
  const response = await fetch(ratesUrl(), { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const body = (await response.json()) as {
    result?: string;
    base_code?: string;
    time_last_update_unix?: number;
    time_next_update_unix?: number;
    rates?: Record<string, number>;
  };
  if (body.result !== 'success' || body.base_code !== BASE || !body.rates) {
    throw new Error('unexpected response');
  }
  const publishedAt = new Date((body.time_last_update_unix ?? Date.now() / 1000) * 1000);
  // Never ask more than once an hour, whatever the provider says.
  const next = Math.max((body.time_next_update_unix ?? 0) * 1000, Date.now() + 60 * 60 * 1000);
  return {
    rates: new Map(Object.entries(body.rates).filter(([, rate]) => rate > 0)),
    publishedAt,
    nextUpdateAt: new Date(next),
  };
}

async function refresh() {
  if (!cached) {
    const stored = await ExchangeRatesModel.findOne({ base: BASE });
    if (stored) cached = stored;
  }
  if (isFresh(cached) || Date.now() < retryAt) return;
  try {
    const fetched = await fetchRates();
    cached = fetched;
    await ExchangeRatesModel.updateOne({ base: BASE }, { $set: fetched }, { upsert: true });
  } catch (error) {
    retryAt = Date.now() + RETRY_MS;
    console.warn(`Exchange rates: ${(error as Error).message}`);
  }
}

/** The latest known rate, possibly some days old, or null when there is none. */
export async function getExchangeRate(from: string, to: string): Promise<ExchangeRate | null> {
  if (!isFresh(cached)) {
    // One refresh at a time, however many requests are waiting.
    refreshing ??= refresh().finally(() => (refreshing = null));
    await refreshing;
  }
  const fromRate = cached?.rates.get(from);
  const toRate = cached?.rates.get(to);
  if (!cached || !fromRate || !toRate) return null;
  return { rate: toRate / fromRate, date: cached.publishedAt };
}
