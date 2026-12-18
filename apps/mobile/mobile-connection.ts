// A release on a physical phone cannot use the development machine's loopback.
// Keep the shared client's URL checks for all platforms.
export function connectMobile<T>(
  configured: string | undefined,
  iosRelease: boolean,
  createClient: (url: string) => T,
): T | null {
  try {
    const address = configured ?? "http://127.0.0.1:3001";
    if (iosRelease) {
      if (!/^https:\/\/[^/]/i.test(address) || /[\s\\?#@]/.test(address))
        return null;
      const url = new URL(address);
      const host = url.hostname.toLowerCase().replace(/\.$/, "");
      if (
        !host ||
        /(^|\.)localhost$|^127\.\d+\.\d+\.\d+$|^0\.0\.0\.0$|^\[::1?\]$|^\[::ffff:7f[0-9a-f]{2}:/i.test(
          host,
        )
      )
        return null;
    }
    return createClient(address);
  } catch {
    // Do not include potentially sensitive configuration in logs or UI.
    return null;
  }
}
