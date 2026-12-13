const operations: Readonly<Record<string, string>> = Object.freeze({
  business: "GET /business",
  categories: "GET /categories",
  globalizationContext: "GET /globalization/context",
  services: "GET /services",
  professionals: "GET /professionals",
  availability: "GET /availability",
  booking: "GET /bookings/:id",
  createBooking: "POST /bookings",
  cancelBooking: "DELETE /bookings/:id",
  result: "GET /results/:id",
  discovery: "GET /discovery",
  tools: "GET /ai/tools",
  createWebhook: "POST /webhooks",
  authorizeAi: "POST /ai/authorize",
});
const known = new Set(Object.values(operations));
export const UNKNOWN_PUBLIC_OPERATION = "UNKNOWN";
export const ALL_PUBLIC_OPERATIONS = "ALL";

export function publicApiOperation(handlerName: string): string {
  return Object.prototype.hasOwnProperty.call(operations, handlerName)
    ? operations[handlerName]!
    : UNKNOWN_PUBLIC_OPERATION;
}

export function boundedPublicOperation(operation: string): string {
  return known.has(operation) ? operation : UNKNOWN_PUBLIC_OPERATION;
}
