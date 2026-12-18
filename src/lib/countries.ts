export const COUNTRY_CODES = [
  'US', 'GB', 'DE', 'FR', 'NL', 'ES', 'IT', 'IE', 'PT', 'BE', 'AT', 'CH', 'SE', 'NO', 'DK', 'FI', 'PL', 'CZ', 'JP', 'KR', 'CN', 'HK', 'SG', 'IN', 'AU', 'NZ', 'CA', 'MX', 'BR', 'AR', 'ZA', 'AE', 'IL',
];

const EU = new Set(['DE', 'FR', 'NL', 'ES', 'IT', 'IE', 'PT', 'BE', 'AT', 'SE', 'DK', 'FI', 'PL', 'CZ']);

export function countryName(code: string, locale = 'en'): string {
  try {
    return new Intl.DisplayNames([locale], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}

export function flag(code: string): string {
  if (!/^[A-Z]{2}$/.test(code)) return '';
  return String.fromCodePoint(...[...code].map((c) => 0x1f1a5 + c.charCodeAt(0)));
}

/** Suggest the reverse-charge note for cross-border B2B in the EU/UK when seller and buyer countries differ. */
export function suggestsReverseCharge(sellerCountry: string, buyerCountry: string, isBusiness: boolean): boolean {
  if (!isBusiness || sellerCountry === buyerCountry) return false;
  return EU.has(buyerCountry) || buyerCountry === 'GB';
}

export const CURRENCY_FOR_COUNTRY: Record<string, string> = {
  US: 'USD', GB: 'GBP', DE: 'EUR', FR: 'EUR', NL: 'EUR', ES: 'EUR', IT: 'EUR', IE: 'EUR', PT: 'EUR', BE: 'EUR', AT: 'EUR', FI: 'EUR', CH: 'CHF', SE: 'SEK', NO: 'NOK', DK: 'DKK', PL: 'PLN', CZ: 'CZK', JP: 'JPY', KR: 'KRW', CN: 'CNY', HK: 'HKD', SG: 'SGD', IN: 'INR', AU: 'AUD', NZ: 'NZD', CA: 'CAD', MX: 'MXN', BR: 'BRL', ZA: 'ZAR',
};
