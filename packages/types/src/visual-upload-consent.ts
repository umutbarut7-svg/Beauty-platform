import type { ReusableVisualConsent, VisualArea } from "./mvp-visual.js";
import { scopedVisualConsent } from "./visual-session-scope.js";
import { activeWindow } from "./visual-report-read.js";

// Server returns only the currently valid reusable grant, never an old
// single-use grant. Reject cross-area, stale and malformed responses.
export function readReusableVisualConsent(
  raw: unknown,
  area: VisualArea,
  version: string,
  now = Date.now(),
): ReusableVisualConsent | null {
  if (!raw || typeof raw !== "object" || !("consent" in raw))
    throw new Error("Fotoğraf izni doğrulanamadı.");
  const grant = raw.consent;
  if (grant === null) return null;
  if (
    !scopedVisualConsent(grant, area, version) ||
    !("reusable" in grant) ||
    grant.reusable !== true ||
    ("purpose" in grant &&
      grant.purpose !== undefined &&
      grant.purpose !== "SELF_ANALYSIS") ||
    !("expiresAt" in grant) ||
    typeof grant.expiresAt !== "string" ||
    !activeWindow(grant.expiresAt, now)
  )
    throw new Error("Fotoğraf izni doğrulanamadı.");
  return {
    id: grant.id,
    area,
    policyVersion: version,
    expiresAt: grant.expiresAt,
    reusable: true,
  };
}

export async function confirmUnusedPhotoDiscard(
  request: () => Promise<unknown>,
) {
  const receipt = await request();
  if (
    receipt &&
    typeof receipt === "object" &&
    "status" in receipt &&
    receipt.status === "LINKED"
  )
    return; // preserve a session with an uncertain receipt
  await confirmWithdrawal(async () => receipt);
}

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
