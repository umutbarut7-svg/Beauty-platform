import { BadRequestException } from "@nestjs/common";
import { portfolio } from "@beauty-platform/types";

type Approval = {
  publicAvatarUrl?: string | null;
  publicAvatarApprovedAt?: Date | null;
  publicAvatarApprovedBy?: string | null;
};
const cleared = {
  publicAvatarUrl: null,
  publicAvatarApprovedAt: null,
  publicAvatarApprovedBy: null,
} as const;

/** Separate consent for a portrait; never inherits the private avatar/portfolio. */
export function avatarPublication(
  url: string | null | undefined,
  approved: boolean | undefined,
  actorId: string,
  reset: boolean,
): Approval {
  if (
    url != null &&
    (reset ||
      approved !== true ||
      !actorId ||
      portfolio.sample(url)?.kind !== "Fotoğraf")
  )
    throw new BadRequestException("STAFF_AVATAR_PUBLICATION_APPROVAL_REQUIRED");
  if (reset || url === null) return cleared;
  if (url === undefined) return {};
  return {
    publicAvatarUrl: url,
    publicAvatarApprovedAt: new Date(),
    publicAvatarApprovedBy: actorId,
  };
}

export function publicAvatar(row: Approval, verified: boolean) {
  if (
    !verified ||
    !(row.publicAvatarApprovedAt instanceof Date) ||
    !Number.isFinite(row.publicAvatarApprovedAt.getTime()) ||
    !row.publicAvatarApprovedBy ||
    portfolio.sample(row.publicAvatarUrl)?.kind !== "Fotoğraf"
  )
    return undefined;
  return row.publicAvatarUrl;
}
