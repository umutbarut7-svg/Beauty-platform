// Exact EAN-8, UPC-A and EAN-13 checksums; never coerce numbers or strip zeroes.
export function retailBarcode(value: unknown): string | undefined {
  if (
    typeof value !== "string" ||
    !/^(?:\d{8}|\d{12}|\d{13})$/.test(value) ||
    /^0+$/.test(value)
  )
    return undefined;
  const digits = [...value].map(Number);
  const expected = digits.pop()!;
  const sum = digits
    .reverse()
    .reduce(
      (total, digit, index) => total + digit * (index % 2 === 0 ? 3 : 1),
      0,
    );
  return (10 - (sum % 10)) % 10 === expected ? value : undefined;
}
