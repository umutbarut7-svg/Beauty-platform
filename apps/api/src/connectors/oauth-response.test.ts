import { it, expect } from "vitest";
import { tokenResponse } from "./oauth-response.js";
it("rejects ambiguous, oversized and malformed OAuth receipts", async () => {
  await expect(
    tokenResponse(Response.json({ access_token: "value", error: "failed" })),
  ).rejects.toThrow();
  await expect(
    tokenResponse(Response.json({ a: "x".repeat(65536) })),
  ).rejects.toThrow();
  await expect(
    tokenResponse(
      new Response(new Uint8Array([123, 34, 97, 34, 58, 34, 255, 34, 125])),
    ),
  ).rejects.toThrow();
  await expect(
    tokenResponse(Response.json({ error: "invalid_grant" }, { status: 400 })),
  ).resolves.toEqual({ error: "invalid_grant" });
});
