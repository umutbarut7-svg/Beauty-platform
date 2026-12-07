export type QuoteMutation = Readonly<{
  businessId: string;
  quoteId: string;
  actorId: string;
  action: "QUOTE" | "DECLINE" | "CANCEL";
  expectedRevision: number;
  unitPrice: string | null;
  currency: string | null;
  note: string;
}>;

export function quoteMutationFingerprint(input: QuoteMutation): string {
  if (
    !input.businessId || !input.quoteId || !input.actorId ||
    !Number.isSafeInteger(input.expectedRevision) ||
    input.expectedRevision < 0
  ) {
    throw new Error("Invalid quote mutation identity");
  }
  if (input.action === "QUOTE") {
    if (
      !input.unitPrice ||
      !/^(?:0|[1-9][0-9]{0,9})(?:\.[0-9]{1,2})?$/.test(input.unitPrice) ||
      !/[1-9]/.test(input.unitPrice) ||
      !input.currency || !/^[A-Z]{3}$/.test(input.currency)
    ) {
      throw new Error("Invalid quote price or currency");
    }
  } else if (
    !["DECLINE", "CANCEL"].includes(input.action) ||
    input.unitPrice !== null || input.currency !== null
  ) {
    throw new Error("Invalid quote action");
  }
  return JSON.stringify([
    input.businessId,
    input.quoteId,
    input.actorId,
    input.action,
    input.expectedRevision,
    input.unitPrice,
    input.currency,
    input.note.trim(),
  ]);
}

export function matchesQuoteReplay(
  storedFingerprint: string,
  input: QuoteMutation,
): boolean {
  return storedFingerprint === quoteMutationFingerprint(input);
}
