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

// Arm only after returning from the native picker. Once interrupted,
// foregrounding must not resume the previous upload automatically.
export function photoTransferWindow(
  visibility: { readonly current: number },
  state: () => string | null | undefined,
) {
  const initial = visibility.current;
  let stopped = false;
  return () => {
    const value = state();
    if (visibility.current !== initial || (value != null && value !== "active"))
      stopped = true;
    return !stopped;
  };
}

// A successful HTTP response alone is not proof of revocation or erasure.
export async function confirmWithdrawal(
  request: () => Promise<unknown>,
): Promise<void> {
  const receipt = await request();
  if (
    !receipt ||
    typeof receipt !== "object" ||
    Array.isArray(receipt) ||
    !("status" in receipt) ||
    receipt.status !== "REVOKED" ||
    !("physicalErasure" in receipt) ||
    receipt.physicalErasure !== "PENDING_WORKER"
  )
    throw new Error("İznin geri çekildiği doğrulanamadı.");
}
