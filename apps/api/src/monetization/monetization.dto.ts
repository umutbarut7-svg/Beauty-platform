import {
  ArrayMaxSize,
  IsBoolean,
  IsArray,
  IsDateString,
  IsInt,
  Max,
  Min,
  ValidateNested,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from "class-validator";
import { Type } from "class-transformer";
import { SUBSCRIPTION_STATUSES } from "./monetization.types.js";
const ID = /^[A-Za-z0-9_-]{1,128}$/;
const MINOR = /^[1-9]\d{0,18}$/;
export class SubscriptionTransitionDto {
  @IsIn(SUBSCRIPTION_STATUSES) status!: (typeof SUBSCRIPTION_STATUSES)[number];
  @IsString() @MaxLength(500) reason!: string;
}
export class UsageIngestionDto {
  @IsString() @Matches(ID) marketId!: string;
  @IsString() @Matches(/^[a-z][a-z0-9_.-]{1,63}$/) metric!: string;
  @IsString() @Matches(MINOR) quantity!: string;
  @IsString() @MaxLength(80) source!: string;
  @IsString() @Matches(ID) idempotencyKey!: string;
  @IsDateString() occurredAt!: string;
}
export class RefundDto {
  @IsString() @Matches(ID) originalEntryId!: string;
  @IsString() @Matches(MINOR) amountMinor!: string;
  @IsString() @Matches(ID) idempotencyKey!: string;
  @IsString() @MaxLength(500) reason!: string;
}
export class ForecastDto {
  @IsString() @Matches(/^\d{1,3}$/) horizonDays!: string;
  @IsOptional() periods?: Array<{
    amountMinor: string;
    currency: string;
    evidenceId: string;
  }>;
}

export class OpenCashShiftDto {
  @IsOptional() @IsString() @Matches(ID) requestId?: string;
  @IsString() @Matches(/^(?:0|[1-9]\d{0,17})$/) amountMinor!: string;
  @IsString() @Matches(/^[A-Z]{3}$/) currency!: string;
}
export class CloseCashShiftDto {
  @IsString() @Matches(/^(?:0|[1-9]\d{0,17})$/) countedMinor!: string;
  @IsOptional() @IsString() @MaxLength(500) varianceReason?: string;
}

export class CashDrawerMovementDto {
  @IsIn(["IN", "OUT"]) direction!: "IN" | "OUT";
  @IsString() @Matches(/^[1-9]\d{0,17}$/) amountMinor!: string;
  @IsString() @MaxLength(500) reason!: string;
  @IsString() @Matches(ID) requestId!: string;
}

export const appointmentTenders = ["CASH", "POS", "BANK_TRANSFER"] as const;
export type AppointmentTender = (typeof appointmentTenders)[number];
export class TenderCorrectionDto {
  @Matches(ID) requestId!: string;
  @Matches(ID) saleId!: string;
  @IsBoolean() retail!: boolean;
  @IsInt() @Min(0) @Max(2147483646) revision!: number;
  @IsIn(appointmentTenders) priorMethod!: AppointmentTender;
  @IsIn(appointmentTenders) method!: AppointmentTender;
  @Matches(/^[1-9]\d{0,17}$/) amountMinor!: string;
  @IsString() @MaxLength(300) reason!: string;
}
export class AppointmentCollectionDto {
  @IsIn(appointmentTenders) method!: AppointmentTender;
  @IsOptional() @IsString() @Matches(/^[1-9]\d{0,17}$/) amountMinor?: string;
  @IsOptional() @IsString() @Matches(ID) requestId?: string;
}

export class TicketProductDto {
  @IsString() @Matches(ID) productId!: string;
  @IsInt() @Min(1) @Max(1000) quantity!: number;
  @IsOptional() @IsInt() @Min(0) @Max(2147483647) expectedRevision?: number;
  @IsOptional()
  @IsString()
  @Matches(/^[1-9]\d{0,17}$/)
  expectedUnitAmountMinor?: string;
}

export class AppointmentTicketDto {
  @IsOptional() @IsInt() @Min(1) @Max(99) discountPercent?: number;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => TicketProductDto)
  products?: TicketProductDto[];
}

export class RetailTicketDto extends AppointmentTicketDto {
  @IsOptional() @IsString() @Matches(ID) businessCustomerId?: string;
  @IsString() @Matches(ID) requestId!: string;
  @IsString() @Matches(/^[A-Z]{3}$/) currency!: string;
}

class TicketReturnAllocationDto {
  @IsString() @Matches(ID) originalEntryId!: string;
  @IsString() @Matches(/^[1-9]\d{0,17}$/) amountMinor!: string;
}

export class TicketLineReturnDto {
  @IsString() @Matches(ID) requestId!: string;
  @IsInt() @Min(1) @Max(1000) quantity!: number;
  @IsBoolean() restock!: boolean;
  @IsString() @MaxLength(500) reason!: string;
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => TicketReturnAllocationDto)
  allocations!: TicketReturnAllocationDto[];
}

export class ExternalTenderComparisonDto {
  @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) day!: string;
  @IsString() @Matches(/^[A-Z]{3}$/) currency!: string;
  @IsIn(["POS", "BANK_TRANSFER"]) method!: "POS" | "BANK_TRANSFER";
  @IsString() @Matches(/^(?:0|[1-9]\d{0,17})$/) collectedMinor!: string;
  @IsString() @Matches(/^(?:0|[1-9]\d{0,17})$/) refundedMinor!: string;
  @IsIn(["COMPLETE", "PARTIAL", "UNKNOWN"]) coverage!:
    "COMPLETE" | "PARTIAL" | "UNKNOWN";
  @IsIn(["GROSS_TRANSACTIONS", "NET_SETTLEMENT", "UNKNOWN"]) basis!:
    "GROSS_TRANSACTIONS" | "NET_SETTLEMENT" | "UNKNOWN";
  @IsString() @MaxLength(128) evidenceId!: string;
}
