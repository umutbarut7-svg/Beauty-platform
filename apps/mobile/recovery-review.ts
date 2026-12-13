// Single platform-independent financial contract.
import { recoveryReview } from "@beauty-platform/types";
export const {
  REASONS,
  parseReviewPage,
  readReviewQueue,
  cancelPreparedReview,
  parseReviewEvidence,
  inspectRecoveryEvidence,
  resolveRecordedReview,
} = recoveryReview;
export type ReviewReason = recoveryReview.ReviewReason;
export type ReviewItem = recoveryReview.ReviewItem;
export type ReviewEvidence = recoveryReview.ReviewEvidence;
