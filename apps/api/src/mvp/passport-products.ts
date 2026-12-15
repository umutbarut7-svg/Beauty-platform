// A stock receipt can contain private costs, quantities and internal IDs.
// Only expose the original name if it is still public and unchanged.
export function passportProducts(
  appointmentId: string,
  lines: readonly {
    product: { name: string; isPublic: boolean; isActive: boolean };
    operation: { response: unknown };
    productId: string;
  }[],
) {
  const names = new Set<string>();
  for (const { product, operation, productId } of lines) {
    const r = operation.response;
    if (
      !product.isActive ||
      !product.isPublic ||
      !r ||
      typeof r !== "object" ||
      Array.isArray(r)
    )
      continue;
    const receipt = r as Record<string, unknown>;
    if (
      receipt.kind === "APPOINTMENT_MATERIAL" &&
      receipt.appointmentId === appointmentId &&
      receipt.productId === productId &&
      receipt.productName === product.name &&
      product.name.trim() &&
      product.name.length <= 200
    )
      names.add(product.name);
  }
  return [...names];
}
