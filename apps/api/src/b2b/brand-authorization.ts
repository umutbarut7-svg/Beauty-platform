export type BrandAuthorization = Readonly<{
  brandId: string;
  supplierBusinessId: string;
  marketId: string;
  categoryId: string;
  status: "VERIFIED" | "DECLARED" | "REVOKED";
  validFrom: Date;
  validUntil: Date;
  revokedAt: Date | null;
}>;

export type BrandScope = Readonly<{
  brandId: string;
  supplierBusinessId: string;
  marketId: string;
  categoryId: string;
}>;

// Only use authoritative, server-resolved evidence; never client claims.
export function hasVerifiedBrandAuthorization(
  evidence: BrandAuthorization,
  scope: BrandScope,
  now: Date,
): boolean {
  const start = evidence.validFrom.getTime();
  const end = evidence.validUntil.getTime();
  const time = now.getTime();
  return (
    [start, end, time].every(Number.isFinite) &&
    start < end &&
    start <= time &&
    time < end &&
    evidence.status === "VERIFIED" &&
    evidence.revokedAt === null &&
    scope.brandId.length > 0 &&
    scope.supplierBusinessId.length > 0 &&
    scope.marketId.length > 0 &&
    scope.categoryId.length > 0 &&
    evidence.brandId === scope.brandId &&
    evidence.supplierBusinessId === scope.supplierBusinessId &&
    evidence.marketId === scope.marketId &&
    evidence.categoryId === scope.categoryId
  );
}
