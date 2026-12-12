import { signedTender } from "@beauty-platform/types";
import { createPublicKey, verify } from "node:crypto";
import {
  BadRequestException,
  ServiceUnavailableException,
} from "@nestjs/common";
export type SignedTenderEvidence = {
  version: "ORZELL_TENDER_TOTALS_V1";
  evidenceId: string;
  signerId: string;
  businessId: string;
  method: "POS" | "BANK_TRANSFER";
  currency: "TRY";
  start: string;
  end: string;
  issuedAt: string;
  coverage: "COMPLETE" | "PARTIAL" | "UNKNOWN";
  basis: "GROSS_TRANSACTIONS" | "NET_SETTLEMENT" | "UNKNOWN";
  collectedMinor: string;
  refundedMinor: string;
  signature: string;
};
const id = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const instant = (v: unknown): v is string =>
  typeof v === "string" &&
  v.length === 24 &&
  Number.isFinite(Date.parse(v)) &&
  new Date(v).toISOString() === v;
const amount = (v: unknown): v is string =>
  typeof v === "string" && /^(0|[1-9][0-9]{0,17})$/.test(v);
export function canonicalTenderEvidence(e: SignedTenderEvidence) {
  return Buffer.from(
    JSON.stringify([
      e.version,
      e.evidenceId,
      e.signerId,
      e.businessId,
      e.method,
      e.currency,
      e.start,
      e.end,
      e.issuedAt,
      e.coverage,
      e.basis,
      e.collectedMinor,
      e.refundedMinor,
    ]),
    "utf8",
  );
}
function configuredTenderSigner(
  businessId: string,
  method: signedTender.TenderMethod,
) {
  // One explicitly configured pilot tenant and pinned Ed25519 public keys.
  // No trust of client supplied keys, URLs, certificates or bank names.
  if (
    process.env.ORZELL_SIGNED_TENDER_ENABLED !== "true" ||
    !id(businessId) ||
    process.env.ORZELL_SIGNED_TENDER_BUSINESS_ID !== businessId
  )
    throw new ServiceUnavailableException("SIGNED_TENDER_NOT_CONFIGURED");
  const prefix = "ORZELL_SIGNED_TENDER";
  const scopedSigners = signedTender.tenderMethods.some(
    (candidate) =>
      process.env[`${prefix}_${candidate}_SIGNER_ID`] !== undefined ||
      process.env[`${prefix}_${candidate}_PUBLIC_KEY_DER_BASE64`] !== undefined,
  );
  // Retain the original single-signer setup. Once method-specific settings
  // are present, an absent or invalid method fails closed.
  const signerPrefix = scopedSigners ? `${prefix}_${method}` : prefix;
  const signerId = process.env[`${signerPrefix}_SIGNER_ID`];
  const der = process.env[`${signerPrefix}_PUBLIC_KEY_DER_BASE64`];
  if (
    !id(signerId) ||
    !der ||
    der.length > 512 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(der)
  )
    throw new ServiceUnavailableException("SIGNED_TENDER_NOT_CONFIGURED");
  let key;
  try {
    const bytes = Buffer.from(der, "base64");
    if (bytes.toString("base64") !== der) throw new Error();
    key = createPublicKey({ key: bytes, format: "der", type: "spki" });
    if (key.asymmetricKeyType !== "ed25519") throw new Error();
  } catch {
    throw new ServiceUnavailableException("SIGNED_TENDER_NOT_CONFIGURED");
  }
  return { signerId, key };
}

export function configuredTenderMethods(businessId: string) {
  return signedTender.tenderMethods.filter((method) => {
    try {
      configuredTenderSigner(businessId, method);
      return true;
    } catch (error) {
      if (!(error instanceof ServiceUnavailableException)) throw error;
      return false;
    }
  });
}

export function verifyTenderEvidence(
  raw: unknown,
  scope: {
    businessId: string;
    method: "POS" | "BANK_TRANSFER";
    start: Date;
    end: Date;
  },
  now: Date,
) {
  const { signerId, key } = configuredTenderSigner(
    scope.businessId,
    scope.method,
  );
  const fail = () => new BadRequestException("INVALID_SIGNED_TENDER_EVIDENCE");
  if (
    !raw ||
    typeof raw !== "object" ||
    Array.isArray(raw) ||
    Object.keys(raw).length !== signedTender.evidenceFields.length ||
    signedTender.evidenceFields.some(
      (k) => !Object.prototype.hasOwnProperty.call(raw, k),
    )
  )
    throw fail();
  const e = raw as SignedTenderEvidence;
  if (
    e.version !== "ORZELL_TENDER_TOTALS_V1" ||
    !id(e.evidenceId) ||
    e.signerId !== signerId ||
    e.businessId !== scope.businessId ||
    e.method !== scope.method ||
    e.currency !== "TRY" ||
    !instant(e.start) ||
    !instant(e.end) ||
    !instant(e.issuedAt) ||
    e.start !== scope.start.toISOString() ||
    e.end !== scope.end.toISOString() ||
    Date.parse(e.issuedAt) < scope.end.getTime() ||
    Date.parse(e.issuedAt) > now.getTime() ||
    !["COMPLETE", "PARTIAL", "UNKNOWN"].includes(e.coverage) ||
    !["GROSS_TRANSACTIONS", "NET_SETTLEMENT", "UNKNOWN"].includes(e.basis) ||
    !amount(e.collectedMinor) ||
    !amount(e.refundedMinor) ||
    typeof e.signature !== "string" ||
    !/^[A-Za-z0-9_-]{86}$/.test(e.signature)
  )
    throw fail();
  const signature = Buffer.from(e.signature, "base64url");
  if (
    signature.length !== 64 ||
    signature.toString("base64url") !== e.signature ||
    !verify(null, canonicalTenderEvidence(e), key, signature)
  )
    throw fail();
  return e;
}
