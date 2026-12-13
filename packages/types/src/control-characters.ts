// Reject exactly ASCII C0 control characters and DEL, without altering Unicode.
export function hasAsciiControlCharacters(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 31 || code === 127) return true;
  }
  return false;
}
