import { Schema, model } from 'mongoose';

/**
 * The latest exchange rates (DAN-111), one document per base currency, replaced once a day. Kept
 * so a restart or a provider outage still has rates. See backend/src/exchangeRates.ts.
 */
const exchangeRatesSchema = new Schema({
  base: { type: String, required: true, unique: true },
  // Units of each currency per one unit of the base, e.g. { VND: 26082.43, CNY: 6.71 }.
  rates: { type: Map, of: Number, required: true },
  // When the provider published them, and when it will publish the next ones.
  publishedAt: { type: Date, required: true },
  nextUpdateAt: { type: Date, required: true },
});

export const ExchangeRatesModel = model('ExchangeRates', exchangeRatesSchema);
