// Used for matching only. Keep the original Turkish spelling in labels and records.
const turkish: Readonly<Record<string, string>> = {
  I: "i",
  İ: "i",
  ı: "i",
  Ç: "c",
  ç: "c",
  Ğ: "g",
  ğ: "g",
  Ö: "o",
  ö: "o",
  Ş: "s",
  ş: "s",
  Ü: "u",
  ü: "u",
  Â: "a",
  â: "a",
  Î: "i",
  î: "i",
  Û: "u",
  û: "u",
};
export function discoverySearchKey(value?: string): string {
  return (value ?? "")
    .normalize("NFC")
    .replace(/\u0307/g, "")
    .replace(/[IİıÇçĞğÖöŞşÜüÂâÎîÛû]/g, (character) => turkish[character]!)
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}
