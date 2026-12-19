import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO4217CurrencyCode,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";

import { COLOR_CODE, QUANTITY } from "./inventory-quantities.js";
export { COLOR_CODE, QUANTITY } from "./inventory-quantities.js";
const MONEY = /^\d{1,10}(?:\.\d{1,2})?$/;
export class ContributionPageDto {
  @IsOptional()
  @IsString()
  @Matches(
    /^[A-Za-z0-9_-]{1,64}\.\d{13}\.[A-Za-z0-9_-]{1,64}\.[A-Z]{3}(?:\.(?:1|7))?$/,
  )
  after?: string;
  @IsOptional() @IsIn(["1", "7", "30"]) days?: "1" | "7" | "30";
}
export class ProductPageDto {
  @IsOptional() @IsIn(["true"]) lowStock?: "true";
  @IsOptional() @IsString() @Matches(/^[A-Za-z0-9_-]{1,64}$/) after?: string;
}
export class ProductLookupDto {
  @IsString() @Matches(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/) sku!: string;
}
export class MaterialProductPageDto {
  @IsOptional() @IsString() @Matches(/^[A-Za-z0-9_-]{1,64}$/) after?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80) q?: string;
  @IsOptional() @IsString() @Matches(/^(?:\d{8}|\d{12}|\d{13})$/) sku?: string;
}
export class PublicSelectionDto {
  @IsString()
  @MaxLength(1299)
  @Matches(/^[A-Za-z0-9_-]{1,64}(?:,[A-Za-z0-9_-]{1,64}){0,19}$/)
  ids!: string;
}
export class PublicProductPageDto extends ProductPageDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(80) q?: string;
}
export class ProductInput {
  @IsOptional() @IsString() @Matches(QUANTITY) openingQuantity?: string;
  @IsOptional()
  @IsString()
  @Matches(/^\d{1,10}(?:\.\d{1,6})?$/)
  unitCost?: string;
  @IsString() @Matches(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/) sku!: string;
  @IsString() @MinLength(1) @MaxLength(120) name!: string;
  @IsOptional() @IsString() @MaxLength(120) brand?: string;
  @IsOptional() @IsString() @Matches(COLOR_CODE) colorCode?: string;
  @IsOptional() @IsString() @MaxLength(80) modelName?: string;
  @IsOptional() @IsString() @MaxLength(80) seriesName?: string;
  @IsOptional() @IsString() @MaxLength(12) lengthCm?: string;
  @IsOptional()
  @IsString()
  @Matches(/^(?:0|[1-9]\d{0,11})(?:\.\d{1,3})?$|^$/)
  packageNetQuantity?: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @IsString() @Matches(MONEY) price!: string;
  @IsISO4217CurrencyCode() currency!: string;
  @IsIn(["UNIT", "ML", "G"]) unit!: "UNIT" | "ML" | "G";
  @IsString() @Matches(QUANTITY) lowStockThreshold!: string;
  @IsOptional() @IsBoolean() isPublic?: boolean;
}
export class ImportProductsDto {
  @IsString() @Matches(/^[A-Za-z0-9._:-]{8,128}$/) idempotencyKey!: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => ProductInput)
  products!: ProductInput[];
}
export class UpdateProductDto {
  @IsOptional() @IsString() @MaxLength(48000) publicThumbnail?: string;
  @IsOptional() @IsString() @MaxLength(48000) b2bThumbnail?: string;
  @IsOptional() @IsBoolean() b2bAvailable?: boolean;
  @IsInt() @Min(0) @Max(2147483646) expectedRevision!: number;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(120) brand?: string;
  @IsOptional() @IsString() @Matches(COLOR_CODE) colorCode?: string;
  @IsOptional()
  @IsString()
  @Matches(/^(?:0|[1-9]\d{0,11})(?:\.\d{1,3})?$|^$/)
  packageNetQuantity?: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @IsOptional() @IsString() @Matches(MONEY) price?: string;
  @IsOptional() @IsISO4217CurrencyCode() currency?: string;
  @IsOptional() @IsString() @Matches(QUANTITY) lowStockThreshold?: string;
  @IsOptional() @IsBoolean() isPublic?: boolean;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class StockPackagingDto {
  @IsString() @Matches(QUANTITY) netQuantity!: string;
  @IsString() @Matches(/^(?:0|[1-9]\d{0,11})$/) wholePackages!: string;
  @IsString() @Matches(QUANTITY) looseQuantity!: string;
}
export class StockMovementDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => StockPackagingDto)
  packaging?: StockPackagingDto;
  @IsOptional() @IsInt() @Min(0) @Max(2147483646) expectedRevision?: number;
  @IsString() @Matches(/^[A-Za-z0-9._:-]{8,128}$/) idempotencyKey!: string;
  @IsIn(["IN", "OUT"]) direction!: "IN" | "OUT";
  @IsString() @Matches(QUANTITY) quantity!: string;
  @IsString() @MinLength(1) @MaxLength(200) reason!: string;
}

export class ProductCostDto {
  @IsInt() @Min(0) @Max(2147483646) expectedRevision!: number;
  @IsString() @Matches(/^\d{1,10}(?:\.\d{1,6})?$/) unitCost!: string;
  @IsISO4217CurrencyCode() currency!: string;
}

export class PurchaseDeliveryDto {
  @IsInt() @Min(0) @Max(2147483646) expectedRevision!: number;
  @IsString() @Matches(QUANTITY) quantity!: string;
  @IsString() @Matches(/^[A-Za-z0-9._:-]{8,128}$/) idempotencyKey!: string;
}

export class AppointmentMaterialInput {
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,64}$/)
  serviceId?: string;
  @IsString() @Matches(/^[A-Za-z0-9_-]{1,64}$/) productId!: string;
  @IsString() @Matches(QUANTITY) quantity!: string;
}
export class MaterialCorrectionProductDto {
  @IsString() @Matches(/^[A-Za-z0-9_-]{1,64}$/) productId!: string;
  @IsInt() @Min(0) @Max(2147483646) expectedRevision!: number;
}
export class AppointmentConsumptionDto {
  @IsOptional() @IsBoolean() noMaterials?: boolean;
  @IsString() @MinLength(1) @MaxLength(200) reason!: string;
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => AppointmentMaterialInput)
  items!: AppointmentMaterialInput[];
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => MaterialCorrectionProductDto)
  expectedProducts?: MaterialCorrectionProductDto[];
}

export class MaterialRecipeItemDto {
  @IsString() @Matches(/^[A-Za-z0-9_-]{1,64}$/) productId!: string;
  @IsString() @Matches(QUANTITY) quantity!: string;
  @IsString() @MinLength(1) @MaxLength(1024) expectedVariant!: string;
}

export class MaterialRecipeDto {
  @IsInt() @Min(0) @Max(2147483646) expectedRevision!: number;
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => MaterialRecipeItemDto)
  items!: MaterialRecipeItemDto[];
}

export class MaterialCorrectionLineDto {
  @IsString() @Matches(/^[A-Za-z0-9_-]{1,64}$/) movementId!: string;
  @IsString() @Matches(QUANTITY) quantity!: string;
}
export class MaterialCorrectionPreviewDto {
  @IsString() @Matches(/^[A-Za-z0-9_-]{1,64}$/) expectedOperationId!: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => MaterialCorrectionLineDto)
  items!: MaterialCorrectionLineDto[];
}

export class ConfirmMaterialCorrectionDto extends MaterialCorrectionPreviewDto {
  @IsString() @MinLength(1) @MaxLength(200) reason!: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => MaterialCorrectionProductDto)
  expectedProducts!: MaterialCorrectionProductDto[];
}
