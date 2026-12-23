import { gql } from '@apollo/client';

/** What was paid in a currency other than the splitter's settlement currency (DAN-112). */
export type OriginalAmount = {
  currency: string;
  /** Whole minor units of that currency. */
  amount: number;
  /** The rate and its date (YYYY-MM-DD), only while the converted amount is an estimate. */
  rate: number | null;
  rateDate: string | null;
};

/** The money fields group and personal expenses share. */
export type ExpenseMoney = {
  /** Whole minor units of the splitter's settlement currency. */
  amount: number;
  original: OriginalAmount | null;
  /** Converted with a daily rate; nobody has entered the exact amount yet. */
  estimated: boolean;
};

export const EXPENSE_MONEY = `
  amount
  original { currency amount rate rateDate }
  estimated
`;

export type ExchangeRateData = { exchangeRate: { rate: number; date: string } | null };

export const EXCHANGE_RATE = gql`
  query ExchangeRate($from: String!, $to: String!) {
    exchangeRate(from: $from, to: $to) {
      rate
      date
    }
  }
`;
