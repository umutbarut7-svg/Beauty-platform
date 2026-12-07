/** Currency exponents must come from an approved, versioned market configuration. */
export function scale(exponent: number): bigint {
  if (!Number.isInteger(exponent) || exponent < 0 || exponent > 4) throw new RangeError('Invalid currency exponent');
  return 10n ** BigInt(exponent);
}
export function roundHalfAway(n: bigint, d: bigint): bigint {
  if (d <= 0n) throw new RangeError('Invalid denominator');
  const a = n < 0n ? -n : n;
  const result = (a + d / 2n) / d;
  return n < 0n ? -result : result;
}
export function decimalMinor(amount: bigint, exponent: number): string {
  const divisor = scale(exponent);
  const a = amount < 0n ? -amount : amount;
  return (amount < 0n ? '-' : '') + String(a / divisor) + (exponent ? '.' + String(a % divisor).padStart(exponent, '0') : '');
}
export function convertMinor(amount: bigint, rate: string, baseExponent: number, quoteExponent: number): bigint {
  if (!/^\d{1,18}(?:\.\d{1,18})?$/.test(rate)) throw new RangeError('Invalid rate');
  const [whole, fraction = ''] = rate.split('.');
  const numerator = BigInt(whole + fraction);
  if (numerator <= 0n) throw new RangeError('Invalid rate');
  return roundHalfAway(amount * numerator * scale(quoteExponent), scale(baseExponent) * 10n ** BigInt(fraction.length));
}
/** Exact usage numerator in millionths of a minor unit; aggregate before rounding. */
export function usageNumerator(input: bigint, output: bigint, tools: bigint, inputRate: bigint, outputRate: bigint, toolRate: bigint): bigint {
  if ([input, output, tools, inputRate, outputRate, toolRate].some(v => v < 0n)) throw new RangeError('Negative usage or rate');
  return input * inputRate + output * outputRate + tools * toolRate * 1000000n;
}
