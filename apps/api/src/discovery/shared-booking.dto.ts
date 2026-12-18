import { Type } from "class-transformer";
import { RequestedProductDto } from "../appointments/appointment.dto.js";
import {
  IsArray,
  IsBoolean,
  ArrayUnique,
  ArrayMaxSize,
  IsObject,
  ValidateNested,
  IsDateString,
  IsInt,
  IsString,
  IsUUID,
  ValidateIf,
  Equals,
  Matches,
  Max,
  Min,
} from "class-validator";
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
export class SharedBookingTargetDto {
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @Matches(/^[1-9]\d{0,2}(?:,[1-9]\d{0,2}){0,3}$/)
  serviceQuantities?: string;
  @IsString() @Matches(ID) businessId!: string;
  @IsString() @Matches(ID) serviceId!: string;
  @IsString() @Matches(ID) professionalId!: string;
  @IsString() @Matches(ID) locationId!: string;
}
export class SharedAvailabilityQueryDto extends SharedBookingTargetDto {
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,64}(?:,[A-Za-z0-9_-]{1,64}){0,2}$/)
  extra?: string;
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  date!: string;
}
export class SharedCreateBookingDto extends SharedBookingTargetDto {
  @ValidateIf((_o, v) => v !== undefined)
  @IsBoolean()
  requestsExpertConsultation?: boolean;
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
  @IsUUID("4") idempotencyKey!: string;
  @ValidateIf(
    (o) => o.campaignReference !== undefined || o.campaignConsent !== undefined,
  )
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/)
  campaignReference?: string;
  @ValidateIf(
    (o) => o.campaignReference !== undefined || o.campaignConsent !== undefined,
  )
  @Equals("CAMPAIGN_MEASUREMENT_V1")
  campaignConsent?: string;
  @IsDateString({ strict: true })
  @Matches(/(?:Z|[+-]\d{2}:\d{2})$/)
  startsAt!: string;
  @IsString() @Matches(/^\d{1,10}(?:\.\d{1,2})?$/) expectedPrice!: string;
  @IsString() @Matches(/^[A-Z]{3}$/) expectedCurrency!: string;
  @IsInt() @Min(1) @Max(1440) expectedDurationMinutes!: number;
}
export class SharedCancelBookingDto {
  @IsString() @Matches(ID) businessId!: string;
}
