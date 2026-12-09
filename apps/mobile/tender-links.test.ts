import { describe, expect, it, vi } from "vitest";
import {
  parseTenderPage,
  createTenderLink,
  revokeTenderLink,
  type LinkInput,
} from "./tender-links";
const input: LinkInput = {
  day: "2026-12-08",
  method: "POS",
  requestId: "request",
  ledgerEntryId: "entry",
  sourceAlias: "TERMINAL-1",
  reference: "TX-1",
  type: "CHARGE",
  amountMinor: "250",
};
const receipt = {
  id: "link",
  businessId: "a",
  ledgerEntryId: "entry",
  requestId: "request",
  day: input.day,
  method: input.method,
  type: input.type,
  currency: "TRY",
  amountMinor: "250",
  timezone: "Europe/Istanbul",
  status: "ACTIVE",
  provenance: "OPERATOR_ATTESTED_UNVERIFIED",
  createdAt: "2026-12-09T10:00:00Z",
  revokedAt: null,
};
const entry = {
  id: "entry",
  type: "CHARGE",
  amountMinor: "250",
  createdAt: "2026-12-08T10:00:00Z",
  link: receipt,
  linkStatus: "MANUALLY_LINKED",
};
const page = {
  businessId: "a",
  day: input.day,
  method: input.method,
  currency: "TRY",
  timezone: "Europe/Istanbul",
  provenance: receipt.provenance,
  items: [entry],
  nextCursor: null,
};
describe("manual tender transaction links", () => {
  it("distinguishes manual links from verified bank data", () => {
    expect(parseTenderPage(page, "a", input).items[0]?.linkStatus).toBe(
      "MANUALLY_LINKED",
    );
    expect(() =>
      parseTenderPage({ ...page, provenance: "BANK_VERIFIED" }, "a", input),
    ).toThrow();
    expect(() => parseTenderPage(page, "b", input)).toThrow();
  });
  it("rejects foreign ledger links and false matching state", () => {
    expect(() =>
      parseTenderPage(
        {
          ...page,
          items: [{ ...entry, link: { ...receipt, ledgerEntryId: "other" } }],
        },
        "a",
        input,
      ),
    ).toThrow();
    expect(() =>
      parseTenderPage(
        {
          ...page,
          items: [{ ...entry, link: { ...receipt, amountMinor: "251" } }],
        },
        "a",
        input,
      ),
    ).toThrow();
    expect(
      parseTenderPage(
        {
          ...page,
          items: [
            {
              ...entry,
              link: { ...receipt, amountMinor: "251" },
              linkStatus: "REVIEW_REQUIRED",
            },
          ],
        },
        "a",
        input,
      ).items[0]?.linkStatus,
    ).toBe("REVIEW_REQUIRED");
  });
  it("posts exact explicit link and rejects changed receipts", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(receipt)
      .mockResolvedValueOnce({ ...receipt, ledgerEntryId: "other" });
    await createTenderLink({ request }, "a", input);
    await expect(createTenderLink({ request }, "a", input)).rejects.toThrow(
      "receipt mismatch",
    );
    expect(request.mock.calls).toEqual(
      Array(2).fill(["/businesses/a/financial/tender-links", "POST", input]),
    );
  });
  it("revokes a link without posting a refund or deleting ledger data", async () => {
    const request = vi.fn().mockResolvedValue({
      ...receipt,
      status: "REVOKED",
      revokedAt: "2026-12-09T11:00:00Z",
    });
    const link = parseTenderPage(page, "a", input).items[0]!.link!;
    await revokeTenderLink({ request }, "a", link);
    expect(request).toHaveBeenCalledExactlyOnceWith(
      "/businesses/a/financial/tender-links/link/revoke",
      "POST",
    );
  });
});
