export type InventoryUnit = "UNIT" | "ML" | "G";
export interface CatalogProduct {
  publicThumbnail?: string | null;
  b2bThumbnail?: string | null;
  b2bAvailable?: boolean;
  id: string;
  sku: string;
  name: string;
  brand: string | null;
  colorCode?: string | null;
  modelName?: string | null;
  seriesName?: string | null;
  lengthCm?: string | null;
  packageNetQuantity?: string | null;
  description: string | null;
  price: string;
  currency: string;
  unit: InventoryUnit;
  stockQuantity: string;
  lowStockThreshold: string;
  isPublic: boolean;
  isActive: boolean;
  revision: number;
}
export type PublicProduct = Pick<
  CatalogProduct,
  | "id"
  | "publicThumbnail"
  | "colorCode"
  | "modelName"
  | "seriesName"
  | "lengthCm"
  | "packageNetQuantity"
  | "sku"
  | "name"
  | "brand"
  | "description"
  | "price"
  | "currency"
  | "unit"
> & {
  availability: "IN_STOCK" | "OUT_OF_STOCK";
  variantKey?: string;
  variantLabel?: string;
};
export interface ProductPage<T> {
  items: T[];
  nextCursor: string | null;
}
export interface ProductImportRow {
  openingQuantity?: string;
  unitCost?: string;
  sku: string;
  name: string;
  brand?: string;
  colorCode?: string;
  modelName?: string;
  seriesName?: string;
  lengthCm?: string;
  packageNetQuantity?: string;
  price: string;
  currency: string;
  unit: InventoryUnit;
  lowStockThreshold: string;
}
export interface StockPackaging {
  netQuantity: string;
  wholePackages: string;
  looseQuantity: string;
}
export interface StockMovement {
  packaging?: StockPackaging;
  quantityBefore?: string;
  actorId?: string;
  appointmentId?: string;
  serviceName?: string;
  purchaseQuoteId?: string;
  id: string;
  direction: "IN" | "OUT";
  quantity: string;
  quantityAfter: string;
  reason: string;
  createdAt: string;
}

export interface AppointmentMaterialLine {
  serviceId?: string;
  serviceName?: string;
  productId: string;
  productName: string;
  sku: string;
  brand?: string;
  colorCode?: string;
  packageNetQuantity?: string;
  unit: InventoryUnit;
  quantity: string;
  originalQuantity?: string;
  quantityAfter: string;
  movementId: string;
}
export interface AppointmentConsumption {
  noMaterials?: true;
  originalOperationId?: string;
  correctionRevision?: number;
  correctedAt?: string;
  appointmentId: string;
  serviceId: string;
  serviceName: string;
  operationId: string;
  reason: string;
  createdAt: string;
  items: AppointmentMaterialLine[];
}
export interface AppointmentConsumptionInput {
  noMaterials?: true;
  reason: string;
  items: Array<{ productId: string; quantity: string; serviceId?: string }>;
  expectedProducts?: Array<{ productId: string; expectedRevision: number }>;
}
