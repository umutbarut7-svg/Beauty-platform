export type InventoryUnit = "UNIT" | "ML" | "G";
export interface CatalogProduct {
  b2bThumbnail?: string | null;
  b2bAvailable?: boolean;
  id: string;
  sku: string;
  name: string;
  brand: string | null;
  colorCode?: string | null;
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
  | "sku"
  | "name"
  | "brand"
  | "description"
  | "price"
  | "currency"
  | "unit"
> & { availability: "IN_STOCK" | "OUT_OF_STOCK" };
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
  price: string;
  currency: string;
  unit: InventoryUnit;
  lowStockThreshold: string;
}
export interface StockMovement {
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
  unit: InventoryUnit;
  quantity: string;
  quantityAfter: string;
  movementId: string;
}
export interface AppointmentConsumption {
  noMaterials?: true;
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
}
