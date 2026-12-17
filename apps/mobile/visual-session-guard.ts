import type { MvpVisualSession, VisualArea } from "@beauty-platform/types";
import { scopedVisualPhoto } from "./visual-photo-picker";

export function activeWindow(expiresAt: unknown, now = Date.now()) {
  return (
    typeof expiresAt === "string" &&
    /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(expiresAt) &&
    Date.parse(expiresAt) > now
  );
}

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
