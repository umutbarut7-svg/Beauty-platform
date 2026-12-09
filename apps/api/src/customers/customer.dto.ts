import { Transform, Type } from "class-transformer";
import {
  IsBoolean,
  IsDateString,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from "class-validator";

const PHONE = /^\+?[0-9][0-9 ()-]{5,24}$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const GENDERS = ["FEMALE", "MALE", "NON_BINARY", "PREFER_NOT_TO_SAY", "OTHER"];
export class CreateBusinessCustomerDto {
  @IsString() @MinLength(1) @MaxLength(100) firstName!: string;
  @IsString() @MinLength(1) @MaxLength(100) lastName!: string;
  @IsOptional() @IsString() @Matches(PHONE) phone?: string;
  @IsOptional() @IsEmail() @MaxLength(254) email?: string;
  @IsOptional() @IsEmail() @MaxLength(254) alternateEmail?: string;
  @IsOptional() @IsDateString({ strict: true }) birthDate?: string;
  @IsOptional() @IsIn(GENDERS) gender?: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @IsOptional() @IsString() @MaxLength(100) source?: string;
  @IsOptional() @IsString() @Matches(ID) preferredStaffId?: string;
  @IsOptional() @IsBoolean() marketingConsent?: boolean;
  @IsOptional() @IsBoolean() smsConsent?: boolean;
  @IsOptional() @IsBoolean() emailConsent?: boolean;
}
export class ConfirmedCustomerCreateDto {
  @IsString()
  @Matches(
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  )
  requestId!: string;
  @IsString() @MinLength(1) @MaxLength(100) firstName!: string;
  @IsString() @MinLength(1) @MaxLength(100) lastName!: string;
  @IsOptional() @IsString() @Matches(PHONE) phone?: string;
  @IsOptional() @IsEmail() @MaxLength(254) email?: string;
}
export class UpdateBusinessCustomerDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(100) firstName?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(100) lastName?: string;
  @IsOptional() @IsString() @Matches(PHONE) phone?: string;
  @IsOptional() @IsEmail() @MaxLength(254) email?: string;
  @IsOptional() @IsEmail() @MaxLength(254) alternateEmail?: string;
  @IsOptional() @IsDateString({ strict: true }) birthDate?: string;
  @IsOptional() @IsIn(GENDERS) gender?: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @IsOptional() @IsString() @MaxLength(100) source?: string;
  @IsOptional() @IsString() @Matches(ID) preferredStaffId?: string;
  @IsOptional() @IsBoolean() marketingConsent?: boolean;
  @IsOptional() @IsBoolean() smsConsent?: boolean;
  @IsOptional() @IsBoolean() emailConsent?: boolean;
  @IsOptional() @IsBoolean() archived?: boolean;
}
export class RevisionCustomerNameDto {
  @IsString() @MinLength(1) @MaxLength(100) firstName!: string;
  @IsString() @MinLength(1) @MaxLength(100) lastName!: string;
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
  expectedUpdatedAt!: string;
}
export class RevisionCustomerContactDto {
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
  expectedUpdatedAt!: string;
  @ValidateIf((_object, value) => value !== null)
  @IsString()
  @Matches(PHONE)
  phone!: string | null;
  @ValidateIf((_object, value) => value !== null)
  @IsEmail()
  @MaxLength(254)
  email!: string | null;
  @ValidateIf((_object, value) => value !== null)
  @IsEmail()
  @MaxLength(254)
  alternateEmail!: string | null;
}
export class CustomerListQueryDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(100) search?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 25;
  @IsOptional() @IsIn(["createdAt", "name"]) sort = "createdAt";
  @IsOptional() @IsIn(["asc", "desc"]) direction: "asc" | "desc" = "desc";
  @IsOptional()
  @Transform(({ value }) => value === true || value === "true")
  @IsBoolean()
  archived = false;
  @IsOptional() @IsString() @Matches(ID) tagId?: string;
  @IsOptional() @IsString() @Matches(ID) preferredStaffId?: string;
}
export class CustomerHistoryPageQueryDto {
  @IsOptional() @IsString() @Matches(ID) after?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 50;
}
export class CreateCustomerNoteDto {
  @IsString() @MinLength(1) @MaxLength(2000) content!: string;
}
export class ConfirmedNoteCreateDto extends CreateCustomerNoteDto {
  @IsString()
  @Matches(
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  )
  requestId!: string;
}
export class UpdateCustomerNoteDto {
  @IsString() @MinLength(1) @MaxLength(2000) content!: string;
}
export class RevisionCustomerNoteDto extends UpdateCustomerNoteDto {
  @IsDateString({ strict: true }) expectedUpdatedAt!: string;
  @IsString() @MaxLength(2000) expectedContent!: string;
}
export class CreateCustomerTagDto {
  @IsString() @MinLength(1) @MaxLength(80) name!: string;
  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  @MaxLength(80)
  slug?: string;
  @IsOptional() @IsString() @Matches(/^#[0-9A-Fa-f]{6}$/) color?: string;
}
export class UpdateCustomerTagDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80) name?: string;
  @IsOptional() @IsString() @Matches(/^#[0-9A-Fa-f]{6}$/) color?: string;
}

export const CUSTOMER_ACTIVITY_SECTIONS = [
  "appointments",
  "services",
  "payments",
  "retail",
  "operations",
] as const;

export type CustomerActivitySection =
  (typeof CUSTOMER_ACTIVITY_SECTIONS)[number];

export class CustomerActivityQueryDto {
  @IsIn(CUSTOMER_ACTIVITY_SECTIONS) section!: CustomerActivitySection;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit = 25;
  @IsOptional()
  @IsString()
  @MaxLength(512)
  @Matches(/^[A-Za-z0-9_-]+$/)
  cursor?: string;
}
