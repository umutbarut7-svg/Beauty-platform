import type { VisualArea } from "@beauty-platform/types";
import {
  ValidateIf,
  IsArray,
  IsIn,
  IsString,
  MaxLength,
  MinLength,
  ArrayMaxSize,
  Matches,
  IsObject,
  IsInt,
  Min,
  Max,
} from "class-validator";
export class PhotoConsentDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(["HAIR", "SKIN", "NAIL"])
  area?: VisualArea;
  @IsString() @MinLength(1) @MaxLength(100) policyVersion!: string;
  @IsIn([true]) accepted!: true;
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn([true])
  reusable?: true;
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MinLength(1)
  @MaxLength(10000)
  acceptedNotice?: string;
  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(720)
  acceptedRetentionHours?: number;
}
export class TargetPhotoConsentDto {
  @IsIn(["HAIR", "SKIN", "NAIL"]) area!: VisualArea;
  @IsString() @MinLength(1) @MaxLength(100) policyVersion!: string;
  @IsIn([true]) accepted!: true;
  @IsIn([true]) rightsConfirmed!: true;
  @IsString() @MinLength(1) @MaxLength(10000) acceptedNotice!: string;
  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(720)
  acceptedRetentionHours?: number;
}
export class DesiredLookDraftDto {
  @IsIn(["HAIR", "SKIN", "NAIL"]) area!: VisualArea;
  @IsInt() @Min(1) @Max(3) expectedAttempt!: number;
  @IsString() @Matches(/^[A-Za-z0-9_-]{1,64}$/) targetPhotoId!: string;
}
export class DesiredLookCompareDto extends DesiredLookDraftDto {
  @IsString() @MinLength(1) @MaxLength(100) policyVersion!: string;
  @IsString() @MinLength(1) @MaxLength(10000) acceptedNotice!: string;
  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(720)
  acceptedRetentionHours?: number;
  @IsIn([true]) accepted!: true;
}
export class VisualSessionDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(["HAIR", "SKIN", "NAIL"])
  area?: VisualArea;
  @IsString() @MinLength(1) @MaxLength(100) photoId!: string;
  @IsString() @MinLength(1) @MaxLength(1000) @Matches(/\S/) intent!: string;
  @IsString() @MinLength(1) @MaxLength(1000) @Matches(/\S/) target!: string;
}
export class VisualAnswersDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(["HAIR", "SKIN", "NAIL"])
  area?: VisualArea;
  @IsInt() @Min(0) @Max(3) expectedAttempt!: number;
  @IsArray()
  @ArrayMaxSize(3)
  @IsString({ each: true })
  @MinLength(1, { each: true })
  @MaxLength(500, { each: true })
  answers!: string[];
}
export class SemanticQueryDto {
  @IsString() @MinLength(1) @MaxLength(200) @Matches(/\S/) query!: string;
}
export class IndexCatalogDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  @Matches(/^[A-Za-z0-9_-]+$/)
  idempotencyKey!: string;
}
export class RefreshVisualMatchesDto {
  @IsString() @Matches(/^[a-f0-9]{64}$/) expectedRevision!: string;
  @IsString()
  @MinLength(16)
  @MaxLength(100)
  @Matches(/^[A-Za-z0-9_-]+$/)
  requestId!: string;
}
export class VerificationSubmitDto {
  @IsString() @MinLength(1) @MaxLength(100) policyVersion!: string;
  @IsObject() answers!: Record<string, string>;
}
export class VerificationDecisionDto {
  @IsIn(["APPROVED", "REJECTED", "REVOKED"]) decision!:
    "APPROVED" | "REJECTED" | "REVOKED";
  @IsString() @MinLength(1) @MaxLength(1000) @Matches(/\S/) note!: string;
}
