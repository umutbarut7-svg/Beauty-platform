import type { MvpVisualSession, VisualArea } from "@beauty-platform/types";
import { visibleVisualReport } from "./visual-report-view";
import { scopedVisualPhoto } from "./visual-photo-picker";

import { activeWindow } from "./visual-window";
export { activeWindow };

export function validSession(
  session: MvpVisualSession,
  area: VisualArea,
  previous?: MvpVisualSession,
  now = Date.now(),
) {
  if (
    !scopedVisualPhoto(session, area) ||
    !activeWindow(session.expiresAt, now) ||
    !Number.isSafeInteger(session.attempts) ||
    session.attempts < 0 ||
    session.attempts > 3 ||
    (previous &&
      (session.id !== previous.id ||
        previous.area !== area ||
        Date.parse(session.expiresAt) > Date.parse(previous.expiresAt) ||
        session.attempts < previous.attempts))
  )
    return false;
  if (previous) {
    // The API commits the result once per attempt. Never carry draft answers
    // or service matches over to different questions or a different plan.
    if (previous.status === "PLAN" && session.attempts !== previous.attempts)
      return false;
    if (
      previous.attempts === session.attempts &&
      previous.status !== "RUNNING"
    ) {
      if (previous.status !== session.status) return false;
      if (session.status === "PLAN" || session.status === "NEEDS_INFORMATION") {
        const before = visibleVisualReport(previous, now, area);
        const after = visibleVisualReport(session, now, area);
        if (
          !before ||
          !after ||
          previous.model !== session.model ||
          before.searchQuery !== after.searchQuery
        )
          return false;
        for (const key of [
          "steps",
          "observations",
          "limitations",
          "questions",
        ] as const) {
          if (
            before[key].length !== after[key].length ||
            before[key].some((value, index) => value !== after[key][index])
          )
            return false;
        }
      }
    }
  }
  if (session.status === "CREATED")
    return (
      session.attempts === 0 &&
      session.output === null &&
      session.provider === null &&
      session.model === null
    );
  return (
    session.attempts > 0 &&
    ["RUNNING", "NEEDS_INFORMATION", "PLAN", "FAILED"].includes(session.status)
  );
}

export function canAnalyze(
  session: MvpVisualSession,
  area: VisualArea,
  answers: string[],
  now = Date.now(),
) {
  if (!validSession(session, area, undefined, now) || session.attempts >= 3)
    return false;
  if (session.status !== "NEEDS_INFORMATION")
    return session.status === "CREATED" || session.status === "FAILED";
  const questions = session.output?.questions;
  return (
    !!questions?.length &&
    questions.length <= 3 &&
    answers.length === questions.length &&
    questions.every((_, i) => !!answers[i]?.trim() && answers[i]!.length <= 500)
  );
}

// Native and web timers can fire immediately above the signed 32-bit limit.
// Check wall time again after each bounded interval, including after suspension.
export function scheduleVisualExpiry(expiresAt: string, expire: () => void) {
  const deadline = Date.parse(expiresAt);
  let timer: ReturnType<typeof setTimeout>;
  function arm() {
    const remaining = deadline - Date.now();
    if (!Number.isFinite(remaining) || remaining <= 0) {
      expire();
      return;
    }
    timer = setTimeout(arm, Math.min(remaining, 2147483647));
  }
  arm();
  return () => clearTimeout(timer);
}
