import {
  IsIn,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  IsDateString,
} from "class-validator";

export class ResultDto {
  @IsString() @MinLength(1) @MaxLength(2000) @Matches(/\S/) summary!: string;
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  @Matches(/^[A-Za-z0-9_-]+$/)
  idempotencyKey!: string;
}
export class SatisfactionDto {
  @IsIn(["SATISFIED", "UNSATISFIED", "UNSURE"]) outcome!:
    "SATISFIED" | "UNSATISFIED" | "UNSURE";
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  @Matches(/^[A-Za-z0-9_-]+$/)
  idempotencyKey!: string;
}

export class OwnCancellationDto {
  @IsIn(["PENDING", "CONFIRMED"]) expectedStatus!: "PENDING" | "CONFIRMED";
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
  expectedUpdatedAt!: string;
}
