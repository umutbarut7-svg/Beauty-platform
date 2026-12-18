import { Type } from "class-transformer";
import {
  IsInt,
  Min,
  Max,
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsOptional,
  IsObject,
  IsString,
  Equals,
  Matches,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from "class-validator";
import { CreateBusinessCustomerDto } from "../customers/customer.dto.js";
import {
  APPOINTMENT_STATUSES,
  type AppointmentStatus,
} from "./status-transitions.js";

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAYS = [
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
  "SUNDAY",
] as const;

export class AvailabilityQueryDto {
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @Matches(/^[1-9][0-9]{0,2}(?:,[1-9][0-9]{0,2}){0,3}$/)
  serviceQuantities?: string;
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,64}(?:,[A-Za-z0-9_-]{1,64}){0,2}$/)
  extra?: string;
  @IsString() @Matches(ID) locationId!: string;
  @IsString() @Matches(ID) serviceId!: string;
  @IsOptional() @IsString() @Matches(ID) staffMemberId?: string;
  @IsString() @Matches(DATE) @IsDateString({ strict: true }) date!: string;
}
export class CustomerBookingQuoteDto {
  @IsString() @Matches(/^\d{1,10}(?:\.\d{1,2})?$/) price!: string;
  @IsString() @Matches(/^[A-Z]{3}$/) currency!: string;
  @IsDateString({ strict: true })
  @Matches(/(?:Z|[+-]\d{2}:\d{2})$/)
  endsAt!: string;
}
export class RequestedProductDto {
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @Matches(/^[a-f0-9]{64}$/)
  expectedVariant?: string;
  @IsString() @Matches(ID) productId!: string;
  @IsInt() @Min(1) @Max(99) quantity!: number;
  @IsString() @Matches(/^\d{1,10}(?:\.\d{1,2})?$/) price!: string;
}
export class CreateAppointmentDto {
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{8,64}$/)
  checkoutRequestId?: string;
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @Matches(/^[1-9][0-9]{0,2}(?:,[1-9][0-9]{0,2}){0,3}$/)
  serviceQuantities?: string;
  @ValidateIf((_o, v) => v !== undefined)
  @IsArray()
  @ArrayMaxSize(3)
  @ArrayUnique()
  @IsString({ each: true })
  @Matches(ID, { each: true })
  additionalServiceIds?: string[];
  @ValidateIf((_o, v) => v !== undefined)
  @IsArray()
  @ArrayMaxSize(20)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => RequestedProductDto)
  requestedProducts?: RequestedProductDto[];
  @IsString() @Matches(ID) locationId!: string;
  @IsString() @Matches(ID) serviceId!: string;
  @IsString() @Matches(ID) staffMemberId!: string;
  @IsDateString({ strict: true })
  @Matches(/(?:Z|[+-]\d{2}:\d{2})$/)
  startsAt!: string;
  @IsOptional() @IsBoolean() bookForSelf?: boolean;
  @ValidateIf((dto: CreateAppointmentDto) => dto.confirmedQuote !== undefined)
  @IsObject()
  @ValidateNested()
  @Type(() => CustomerBookingQuoteDto)
  confirmedQuote?: CustomerBookingQuoteDto;
  @IsOptional() @IsString() @Matches(ID) customerId?: string;
  @IsOptional() @IsString() @MaxLength(1000) customerNote?: string;
  @IsOptional() @IsString() @MaxLength(1000) internalNote?: string;
  @IsOptional()
  @ValidateNested()
  @Type(() => CreateBusinessCustomerDto)
  customerProfile?: CreateBusinessCustomerDto;
  @IsOptional() @IsObject() categoryAttributes?: Record<
    string,
    string | number | boolean | string[]
  >;
  @IsOptional() @IsString() @MaxLength(64) bookingTimezone?: string;
  @IsOptional() @IsString() @MaxLength(64) customerTimezone?: string;
}
export class ManagerBookingSearchDto {
  @IsOptional() @IsString() @Matches(/^.{2,100}$/) search?: string;
  @IsOptional() @IsString() @Matches(ID) customerId?: string;
}
export class ManagerBookingSlotsDto {
  @IsOptional() @IsIn(["LINKED", "CRM_ONLY"]) accountKind?:
    "LINKED" | "CRM_ONLY";
  @IsString() @Matches(ID) businessCustomerId!: string;
  @IsString() @Matches(ID) staffMemberId!: string;
  @IsString() @Matches(ID) locationId!: string;
  @IsString() @Matches(ID) serviceId!: string;
  @IsString() @Matches(DATE) @IsDateString({ strict: true }) date!: string;
}
export class ManagerBookingCreateDto {
  @IsOptional() @IsIn(["LINKED", "CRM_ONLY"]) accountKind?:
    "LINKED" | "CRM_ONLY";
  @IsString() @Matches(ID) businessCustomerId!: string;
  @IsString() @Matches(ID) staffMemberId!: string;
  @IsString() @Matches(ID) locationId!: string;
  @IsString() @Matches(ID) serviceId!: string;
  @IsString()
  @Matches(
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  )
  requestId!: string;
  @IsDateString({ strict: true }) @Matches(/Z$/) startsAt!: string;
  @IsDateString({ strict: true }) @Matches(/Z$/) endsAt!: string;
  @IsString() @Matches(/^\d{1,10}(?:\.\d{1,2})?$/) price!: string;
  @IsString() @Matches(/^[A-Z]{3}$/) currency!: string;
  @IsBoolean() @Equals(true) customerAgreed!: true;
}
export class UpdateAppointmentDto {
  @IsOptional() @IsIn(APPOINTMENT_STATUSES) status?: AppointmentStatus;
  @IsOptional() @IsString() @Matches(ID) locationId?: string;
  @IsOptional() @IsString() @Matches(ID) serviceId?: string;
  @IsOptional() @IsString() @Matches(ID) staffMemberId?: string;
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/(?:Z|[+-]\d{2}:\d{2})$/)
  startsAt?: string;
  @IsOptional() @IsString() @MaxLength(1000) customerNote?: string;
  @IsOptional() @IsString() @MaxLength(1000) internalNote?: string;
}
export class RescheduleDayDto {
  @IsString() @Matches(DATE) @IsDateString({ strict: true }) day!: string;
}
export class ConfirmedRescheduleDto {
  @IsDateString({ strict: true }) @Matches(/Z$/) startsAt!: string;
  @IsDateString({ strict: true }) @Matches(/Z$/) endsAt!: string;
  @IsDateString({ strict: true }) @Matches(/Z$/) expectedUpdatedAt!: string;
  @IsIn(["PENDING", "CONFIRMED"]) expectedStatus!: "PENDING" | "CONFIRMED";
  @IsBoolean() @Equals(true) customerAgreed!: true;
}
export class CancelAppointmentDto {
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}
export class BusinessAppointmentDayDto {
  @IsString() @Matches(DATE) @IsDateString({ strict: true }) day!: string;
  @IsOptional() @IsString() @Matches(ID) after?: string;
}
export class UpdateAppointmentStatusDto {
  @IsIn(APPOINTMENT_STATUSES) status!: AppointmentStatus;
  @IsOptional() @IsIn(APPOINTMENT_STATUSES) expectedStatus?: AppointmentStatus;
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/Z$/)
  expectedUpdatedAt?: string;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

export class StaffWorkingHourDto {
  @IsIn(DAYS) dayOfWeek!: (typeof DAYS)[number];
  @IsString() @Matches(TIME) startTime!: string;
  @IsString() @Matches(TIME) endTime!: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class ReplaceStaffWorkingHoursDto {
  @IsArray()
  @ArrayMaxSize(35)
  @ArrayUnique(
    (item: StaffWorkingHourDto) =>
      `${item.dayOfWeek}:${item.startTime}:${item.endTime}`,
  )
  @ValidateNested({ each: true })
  @Type(() => StaffWorkingHourDto)
  hours!: StaffWorkingHourDto[];
}
export class CreateStaffTimeOffDto {
  @IsDateString({ strict: true })
  @Matches(/(?:Z|[+-]\d{2}:\d{2})$/)
  startsAt!: string;
  @IsDateString({ strict: true })
  @Matches(/(?:Z|[+-]\d{2}:\d{2})$/)
  endsAt!: string;
  @IsOptional()
  @IsIn(["BREAK", "TIME_OFF", "BLOCKED", "OTHER"])
  type?: "BREAK" | "TIME_OFF" | "BLOCKED" | "OTHER";
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}
export class UpdateStaffTimeOffDto {
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/(?:Z|[+-]\d{2}:\d{2})$/)
  startsAt?: string;
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/(?:Z|[+-]\d{2}:\d{2})$/)
  endsAt?: string;
  @IsOptional()
  @IsIn(["BREAK", "TIME_OFF", "BLOCKED", "OTHER"])
  type?: "BREAK" | "TIME_OFF" | "BLOCKED" | "OTHER";
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

export class ScheduleRevisionDto {
  @IsString() @Matches(/^[a-f0-9]{64}$/) expectedRevision!: string;
}
export class ConfirmedStaffHoursDto extends ReplaceStaffWorkingHoursDto {
  @IsString() @Matches(/^[a-f0-9]{64}$/) expectedRevision!: string;
}
export class ImportStaffHoursDto extends ConfirmedStaffHoursDto {
  @IsString() @Matches(ID) staffId!: string;
}
export class ConfirmedStaffHoursImportDto {
  @IsInt() @Min(1) @Max(50) expectedCount!: number;
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(50)
  @ArrayUnique((entry: ImportStaffHoursDto) => entry.staffId)
  @ValidateNested({ each: true })
  @Type(() => ImportStaffHoursDto)
  entries!: ImportStaffHoursDto[];
}
export class ConfirmedStaffTimeOffDto extends CreateStaffTimeOffDto {
  @IsString() @Matches(/^[a-f0-9]{64}$/) expectedRevision!: string;
}
