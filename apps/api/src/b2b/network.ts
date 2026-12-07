// Internal projection only; inputs must be loaded from authorized server records.
export interface QuoteEvidence { id: string; buyerBusinessId: string; supplierBusinessId: string; productBusinessId: string; observedAt: Date; supplierListed: boolean; supplierVerified: boolean; productActive: boolean; b2bAvailable: boolean }
export function networkSummary(businessId: string, rows: readonly QuoteEvidence[], from: Date, to: Date) {
  const start = from.getTime(), end = to.getTime();
  if (!businessId.trim() || !Number.isFinite(start) || !Number.isFinite(end) || start >= end) throw new Error('Invalid scope');
  const seen = new Map<string,string>();
  const suppliers = new Set<string>();
  for (const r of rows) {
    if (r.buyerBusinessId !== businessId) throw new Error('Scope mismatch');
    const t = r.observedAt.getTime();
    if (!r.id.trim() || !r.supplierBusinessId.trim() || !Number.isFinite(t) || r.productBusinessId !== r.supplierBusinessId || r.supplierBusinessId === businessId) throw new Error('Invalid evidence');
    const signature = JSON.stringify([r.supplierBusinessId,t,r.supplierListed,r.supplierVerified,r.productActive,r.b2bAvailable]);
    if (seen.has(r.id) && seen.get(r.id) !== signature) throw new Error('Conflicting evidence');
    seen.set(r.id,signature);
    if (t >= start && t < end && r.supplierListed === true && r.supplierVerified === true && r.productActive === true && r.b2bAvailable === true) suppliers.add(r.supplierBusinessId);
  }
  return { metric: 'ELIGIBLE_QUOTE_SUPPLIER_COUNT' as const, count: suppliers.size, from: from.toISOString(), to: to.toISOString() };
}
