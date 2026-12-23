/** Offered first wherever a currency is picked. */
export const COMMON_CURRENCIES = ['VND', 'THB', 'CNY', 'KRW', 'JPY', 'SGD', 'MYR', 'USD', 'EUR'];

const names = new Intl.DisplayNames('en', { type: 'currency' });

/** "Chinese Yuan" for CNY. */
export const currencyName = (code: string) => names.of(code) ?? code;

/** Every other currency, by code. */
export const otherCurrencies = (listed: string[]) =>
  Intl.supportedValuesOf('currency').filter((code) => !listed.includes(code));

const rateFormat = new Intl.NumberFormat('vi-VN', { maximumSignificantDigits: 6 });

/** 3891.05 reads "3.891,05", like the amounts next to it. */
export const formatRate = (rate: number) => rateFormat.format(rate);
