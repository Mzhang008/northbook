import { allocate, convertMinor, currencyDecimals, formatMoney, parseMoney, percentOf, toMajor, toMinor, mulRound } from './money';

describe('money', () => {
  it('knows minor-unit decimals per currency', () => {
    expect(currencyDecimals('USD')).toBe(2);
    expect(currencyDecimals('JPY')).toBe(0);
    expect(currencyDecimals('KWD')).toBe(3);
  });

  it('converts major ↔ minor without float drift', () => {
    expect(toMinor(1.005, 'USD')).toBe(101);
    expect(toMinor(0.1 + 0.2, 'USD')).toBe(30);
    expect(toMinor(1234.5, 'JPY')).toBe(1235);
    expect(toMajor(12345, 'USD')).toBe(123.45);
    expect(toMajor(12345, 'JPY')).toBe(12345);
  });

  it('parses user input in common formats', () => {
    expect(parseMoney('1,234.56', 'USD')).toBe(123456);
    expect(parseMoney('1.234,56', 'EUR')).toBe(123456);
    expect(parseMoney('€ 99,5', 'EUR')).toBe(9950);
    expect(parseMoney('12,000', 'USD')).toBe(1200000);
    expect(parseMoney('¥18,500', 'JPY')).toBe(18500);
    expect(parseMoney('-40', 'USD')).toBe(-4000);
    expect(parseMoney('abc', 'USD')).toBeNull();
  });

  it('rounds percentages and multiplications half away from zero', () => {
    expect(percentOf(1005, 10)).toBe(101); // 100.5 → 101
    expect(percentOf(-1005, 10)).toBe(-101);
    expect(mulRound(3333, 1.5)).toBe(5000); // 4999.5 → 5000
  });

  it('allocates without losing a cent', () => {
    const parts = allocate(100, [1, 1, 1]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(100);
    expect(parts).toEqual([34, 33, 33]);
    expect(allocate(-10, [1, 2]).reduce((a, b) => a + b, 0)).toBe(-10);
    expect(allocate(5, [0, 0])).toEqual([0, 0]);
  });

  it('converts between currencies including zero-decimal ones', () => {
    expect(convertMinor(10000, 'USD', 'JPY', 151.2)).toBe(15120); // $100 → ¥15,120
    expect(convertMinor(15120, 'JPY', 'USD', 1 / 151.2)).toBe(10000);
    expect(convertMinor(200000, 'EUR', 'USD', 1.0875)).toBe(217500);
    expect(convertMinor(500, 'USD', 'USD', 3)).toBe(500);
  });

  it('formats with sign and locale', () => {
    expect(formatMoney(123456, 'USD')).toBe('$1,234.56');
    expect(formatMoney(-5000, 'USD')).toBe('−$50.00');
    expect(formatMoney(5000, 'USD', { sign: true })).toBe('+$50.00');
    expect(formatMoney(18500, 'JPY')).toBe('¥18,500');
    expect(formatMoney(123456, 'EUR', { locale: 'de-DE' })).toMatch(/1\.234,56/);
  });
});
