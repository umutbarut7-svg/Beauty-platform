export function customerAssistantHistoryScope(
  businessId: string,
  customerId: string,
  userId: string,
  asOf: Date,
) {
  if (
    !businessId.trim() ||
    !customerId.trim() ||
    !userId.trim() ||
    !Number.isFinite(asOf.getTime())
  )
    throw new RangeError("Invalid customer history scope");

  return {
    businessId,
    businessCustomerId: customerId,
    status: "COMPLETED" as const,
    startsAt: { lte: asOf },
    customer: { userId },
    businessCustomer: {
      businessId,
      archivedAt: null,
      mergedIntoId: null,
      userCustomer: { userId },
    },
  };
}
