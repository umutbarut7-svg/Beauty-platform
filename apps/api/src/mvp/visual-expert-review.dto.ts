import {
  Equals,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";
import {
  EXPERT_REVIEW_KINDS,
  EXPERT_REVIEW_POLICY_VERSION,
  type ExpertReviewKind,
  type VisualArea,
} from "@beauty-platform/types";

const ID = /^[A-Za-z0-9_-]{1,64}$/;
export class ShareExpertReviewDto {
  @IsString() @Matches(ID) analysisId!: string;
  @IsIn(["HAIR", "SKIN", "NAIL"]) area!: VisualArea;
  @IsString() @Matches(/^[0-9a-f]{64}$/) expectedRecipientId!: string;
  @IsString() @Matches(/^[0-9a-f]{64}$/) sourceFingerprint!: string;
  @IsString() @Matches(ID) requestId!: string;
  @Equals(true) accepted!: true;
  @Equals(EXPERT_REVIEW_POLICY_VERSION) policyVersion!: string;
}
export class AppendExpertReviewDto {
  @IsIn(EXPERT_REVIEW_KINDS) kind!: ExpertReviewKind;
  @IsString() @MinLength(1) @MaxLength(1000) note!: string;
  @IsString() @Matches(ID) requestId!: string;
}
export class MineExpertReviewDto {
  @IsOptional() @IsString() @Matches(ID) businessId?: string;
  @IsOptional() @IsString() @Matches(ID) appointmentId?: string;
  @IsOptional() @IsString() @Matches(ID) after?: string;
}
