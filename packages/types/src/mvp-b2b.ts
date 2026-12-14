import type { InventoryUnit } from "./mvp-inventory.js";
export type SupplierKind =
  "BRAND" | "MANUFACTURER" | "DISTRIBUTOR" | "WHOLESALER";
export interface SupplierProfile {
  businessId: string;
  kind: SupplierKind;
  description: string;
  isListed: boolean;
  revision: number;
}
export interface B2BSupplier {
  id: string;
  name: string;
  isVerified: boolean;
  supplierProfile: { kind: SupplierKind; description: string };
}
export interface B2BProduct {
  id: string;
  name: string;
  brand: string | null;
  sku: string;
  description: string | null;
  price: string;
  currency: string;
  unit: InventoryUnit;
}
export interface B2BQuote {
  id: string;
  buyerBusinessId: string;
  supplierBusinessId: string;
  productId: string;
  productName: string;
  sku: string;
  unit: InventoryUnit;
  quantity: string;
  buyerNote: string;
  supplierNote: string | null;
  status: "REQUESTED" | "QUOTED" | "DECLINED" | "CANCELLED";
  quotedUnitPrice: string | null;
  currency: string | null;
  revision: number;
  createdAt: string;
  updatedAt: string;
  buyer: { name: string };
  supplier: { name: string };
}

export type B2BQuoteSide = "BUYER" | "SUPPLIER";

export function b2bQuoteBelongsTo(
  quote: B2BQuote,
  businessId: string,
  side: B2BQuoteSide,
) {
  return (
    typeof quote?.id === "string" &&
    quote.id.length > 0 &&
    (side === "BUYER" ? quote.buyerBusinessId : quote.supplierBusinessId) ===
      businessId
  );
}

export function verifyB2BQuoteReceipt(
  quote: B2BQuote,
  businessId: string,
  side: B2BQuoteSide,
  expected:
    | Pick<B2BQuote, "supplierBusinessId" | "productId">
    | Pick<B2BQuote, "id" | "status" | "revision">,
) {
  if (
    !b2bQuoteBelongsTo(quote, businessId, side) ||
    typeof quote.productName !== "string" ||
    !Number.isSafeInteger(quote.revision) ||
    !["REQUESTED", "QUOTED", "DECLINED", "CANCELLED"].includes(quote.status) ||
    Object.entries(expected).some(
      ([key, value]) => quote[key as keyof B2BQuote] !== value,
    )
  )
    throw new Error("Teklif kayıt sonucu doğrulanamadı.");
  return quote;
}
