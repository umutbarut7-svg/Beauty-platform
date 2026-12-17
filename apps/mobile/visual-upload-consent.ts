// Own only the new consent, never an earlier passport or consultation grant.
export async function withUploadConsent<T>(
  start: () => Promise<T | null>,
  withdraw: () => Promise<unknown>,
  onWithdrawn: () => void,
  onUnconfirmed: () => void,
) {
  let retained = false;
  try {
    const result = await start();
    retained = result !== null;
    return result;
  } finally {
    if (!retained) {
      try {
        await withdraw();
        onWithdrawn();
      } catch {
        onUnconfirmed();
      }
    }
  }
}
