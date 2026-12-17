/** How many digits follow the decimal point in a currency (2 for EUR, 0 for JPY). */
export function minorDigits(currency: string): number {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
      .maximumFractionDigits as number;
  } catch {
    return 2;
  }
}

/** Minor units as text such as `30.00 EUR`, with integer arithmetic only. */
export function formatMinor(minor: number, currency: string | null): string {
  const digits = currency === null ? 2 : minorDigits(currency);
  const sign = minor < 0 ? '-' : '';
  const absolute = Math.abs(Math.trunc(minor));
  const text = String(absolute).padStart(digits + 1, '0');
  const whole = text.slice(0, text.length - digits);
  const fraction = digits === 0 ? '' : `.${text.slice(text.length - digits)}`;
  return `${sign}${whole}${fraction}${currency === null ? '' : ` ${currency}`}`;
}
