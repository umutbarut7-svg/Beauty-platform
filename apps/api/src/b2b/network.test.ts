import { describe, expect, it } from "vitest";
import { networkSummary } from "./network.js";
const from = new Date("2026-12-01T00:00:00Z"), to = new Date("2026-12-08T00:00:00Z");
const row = { id:"q", buyerBusinessId:"b", supplierBusinessId:"s", productBusinessId:"s", observedAt:from, supplierListed:true, supplierVerified:true, productActive:true, b2bAvailable:true };
describe("network evidence", () => {
  it("counts eligible supplier", () => expect(networkSummary("b",[row],from,to).count).toBe(1));
  it("deduplicates quotes and suppliers", () => expect(networkSummary("b",[row,row,{...row,id:"q2"}],from,to).count).toBe(1));
  it("rejects conflicting evidence", () => expect(() => networkSummary("b",[row,{...row,supplierVerified:false}],from,to)).toThrow());
  it("rejects foreign buyer", () => expect(() => networkSummary("b",[{...row,buyerBusinessId:"other"}],from,to)).toThrow());
  it("rejects foreign product", () => expect(() => networkSummary("b",[{...row,productBusinessId:"other"}],from,to)).toThrow());
  it("excludes unverified supplier", () => expect(networkSummary("b",[{...row,supplierVerified:false}],from,to).count).toBe(0));
  it("excludes end boundary", () => expect(networkSummary("b",[{...row,observedAt:to}],from,to).count).toBe(0));
  it("rejects invalid window", () => expect(() => networkSummary("b",[],to,from)).toThrow());
});
