import { useState } from 'react';
import { currencySymbol, formatAmount } from '@bill-splitter/shared';
import AmountInput from './AmountInput';
import { COMMON_CURRENCIES, currencyName, formatRate, otherCurrencies } from '../lib/currencies';
import { dayLabel } from '../lib/moreOptions';
import { openInSafari } from '../lib/homeScreenApp';
import { btn } from '../lib/styles';
import type { ExpenseMoneyState } from '../lib/useExpenseMoney';

/**
 * "How much?" with a currency picker. In another currency than the splitter settles in, the
 * converted amount shows underneath, and the exact amount charged can be entered now or later.
 */
export function MoneyFields({
  money,
  defaultCurrency,
  editing,
  onCurrencyChange,
}: {
  money: ExpenseMoneyState;
  defaultCurrency: string;
  editing: boolean;
  onCurrencyChange?: (from: string, to: string) => void;
}) {
  const { currency, settlement, foreign, entered, exact, estimate, rate, loadingRate } = money;
  // Editing is mostly done to enter the exact amount, so the field is ready then.
  const [exactOpen, setExactOpen] = useState(editing);
  const listed = [...new Set([defaultCurrency, settlement, currency, ...COMMON_CURRENCIES])];
  const noRate = foreign && !rate && !loadingRate;
  const showExact = foreign && (exactOpen || noRate);

  return (
    <div className="flex flex-col gap-3">
      <AmountInput
        // A new currency has other decimals and quick-add steps: start the field afresh.
        key={currency}
        value={entered}
        onChange={money.setEntered}
        currency={currency}
        label="How much?"
        labelAction={
          // The select lies invisibly over its short label: on its own it is as wide as its
          // longest currency name, which does not fit on a phone.
          <span className="relative inline-flex shrink-0 items-center gap-1 rounded-lg border border-input bg-card px-2.5 py-1 text-sm font-medium focus-within:border-primary focus-within:ring-2 focus-within:ring-ring/30 hover:bg-muted">
            {currency}
            <span aria-hidden className="text-xs text-muted-foreground">
              ▾
            </span>
            <select
              aria-label="Currency"
              value={currency}
              onChange={(e) => {
                onCurrencyChange?.(currency, e.target.value);
                money.setCurrency(e.target.value);
              }}
              className="absolute inset-0 w-full cursor-pointer opacity-0"
            >
              <optgroup label="Common">
                {listed.map((code) => (
                  <CurrencyOption key={code} code={code} />
                ))}
              </optgroup>
              <optgroup label="All currencies">
                {otherCurrencies(listed).map((code) => (
                  <CurrencyOption key={code} code={code} />
                ))}
              </optgroup>
            </select>
          </span>
        }
        autoFocus={!editing}
        quickAdd={!editing}
      />

      {foreign && (
        <div className="flex flex-col gap-3 border-t border-border pt-3">
          <div aria-live="polite">
            {exact ? (
              <p className="font-medium tabular-nums">({formatAmount(exact, settlement)})</p>
            ) : (
              estimate && (
                <p className="font-medium tabular-nums">
                  (≈ {formatAmount(estimate, settlement)}){' '}
                  <span className="text-sm font-normal text-muted-foreground">estimated</span>
                </p>
              )
            )}
            {noRate && (
              <p className="text-sm text-warning">
                There is no {currency} exchange rate right now. Enter the amount in {settlement}{' '}
                yourself.
              </p>
            )}
            {rate && !exact && (
              <p className="text-xs text-muted-foreground">
                1 {currency} = {formatRate(rate.rate)} {currencySymbol(settlement)},{' '}
                {dayLabel(rate.date)} ·{' '}
                <a
                  href="https://www.exchangerate-api.com"
                  target="_blank"
                  rel="noreferrer"
                  onClick={openInSafari}
                  className="underline underline-offset-2 hover:text-foreground"
                >
                  Rates By Exchange Rate API
                </a>
              </p>
            )}
          </div>
          {showExact ? (
            <div>
              <AmountInput
                value={exact}
                onChange={money.setExact}
                currency={settlement}
                label={`Exact amount charged, in ${settlement}`}
                quickAdd={false}
              />
              <p className="text-xs text-muted-foreground">
                What your bank or card really took, fees included.
                {!noRate && ' Leave it empty to keep the estimate.'}
              </p>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setExactOpen(true)}
              className={`${btn.small} self-start`}
            >
              Enter the exact amount
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function CurrencyOption({ code }: { code: string }) {
  return (
    <option value={code}>
      {code} · {currencyName(code)}
    </option>
  );
}
