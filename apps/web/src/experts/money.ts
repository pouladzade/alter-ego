/**
 * Money is stored as an integer in minor units (cents). Formatting and parsing
 * work on the digits as text, so a stored value never passes through
 * floating-point arithmetic.
 */

const FALLBACK_DECIMALS = 2;

/** How many digits follow the decimal point for a currency (JPY 0, EUR 2, BHD 3). */
export function currencyDecimals(currency: string | undefined): number {
  if (!currency) return FALLBACK_DECIMALS;
  try {
    const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
      .maximumFractionDigits;
    return digits ?? FALLBACK_DECIMALS;
  } catch {
    return FALLBACK_DECIMALS;
  }
}

/** The amount as plain text in major units: `2980` in EUR is `29.80`, `3000` is `30`. */
export function formatMinorAmount(minor: number, currency: string | undefined): string {
  if (!Number.isSafeInteger(minor)) return '';
  const decimals = currencyDecimals(currency);
  const negative = minor < 0;
  const digits = String(Math.abs(minor)).padStart(decimals + 1, '0');
  const whole = digits.slice(0, digits.length - decimals);
  const fraction = digits.slice(digits.length - decimals);
  const text = /^0*$/.test(fraction) ? whole : `${whole}.${fraction}`;
  return negative ? `-${text}` : text;
}

/** The amount with its currency code, such as `29.80 EUR`. */
export function formatMinor(minor: number, currency: string | undefined): string {
  const amount = formatMinorAmount(minor, currency);
  if (amount === '') return '';
  return currency ? `${amount} ${currency}` : amount;
}

export type MoneyParse = { ok: true; minor: number } | { ok: false; message: string };

/** Reads what the owner typed, such as `29.80` or `30`, into minor units. */
export function parseMinor(text: string, currency: string | undefined): MoneyParse {
  const trimmed = text.trim().replace(/\s+/g, '');
  const decimals = currencyDecimals(currency);
  const match = /^(\d{1,15})(?:[.,](\d*))?$/.exec(trimmed);
  if (!match) return { ok: false, message: 'Use digits and one decimal point, such as 29.80.' };
  const whole = match[1] ?? '0';
  const fraction = match[2] ?? '';
  if (fraction.length > decimals) {
    return {
      ok: false,
      message:
        decimals === 0
          ? 'This currency has no decimals.'
          : `This currency has at most ${decimals} decimals.`,
    };
  }
  const minor = Number(`${whole}${fraction.padEnd(decimals, '0')}`);
  if (!Number.isSafeInteger(minor)) return { ok: false, message: 'This amount is too large.' };
  return { ok: true, minor };
}
