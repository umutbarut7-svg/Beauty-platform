import { MvpApiClient } from "@beauty-platform/types";
import { expect, it, vi } from "vitest";
import { addCustomerNote, readCustomerNotes } from "./business-customers";

const note = {
  id: "note-1",
  businessId: "salon-a",
  customerId: "profile-a",
  content: "Alerji bilgisi güncellendi.",
  createdAt: "2026-12-03T12:00:00Z",
};

it("reads and saves scoped customer notes with trimmed content", async () => {
  const api = new MvpApiClient("https://example.test", async (url, init) => {
    expect(String(url)).toBe(
      "https://example.test/businesses/salon-a/customers/profile-a/notes",
    );
    if (init?.method === "POST") {
      expect(JSON.parse(String(init.body))).toEqual({ content: note.content });
      return Response.json(note);
    }
    return Response.json([note]);
  });
  await expect(readCustomerNotes(api, "salon-a", "profile-a")).resolves.toEqual(
    [note],
  );
  await expect(
    addCustomerNote(api, "salon-a", "profile-a", `  ${note.content} `),
  ).resolves.toEqual(note);
});

it("rejects foreign notes and prevents invalid writes", async () => {
  const fetch = vi.fn(async () =>
    Response.json([{ ...note, customerId: "profile-b" }]),
  );
  const api = new MvpApiClient("https://example.test", fetch);
  await expect(readCustomerNotes(api, "salon-a", "profile-a")).rejects.toThrow(
    "scope mismatch",
  );
  await expect(
    addCustomerNote(api, "salon-a", "profile-a", "  "),
  ).rejects.toThrow("Invalid customer note");
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("rejects note reads and writes returned for another business", async () => {
  const api = new MvpApiClient(
    "https://example.test",
    async (_url, request) => {
      const foreign = { ...note, businessId: "salon-b" };
      return Response.json(request?.method === "POST" ? foreign : [foreign]);
    },
  );
  await expect(readCustomerNotes(api, "salon-a", "profile-a")).rejects.toThrow(
    "scope mismatch",
  );
  await expect(
    addCustomerNote(api, "salon-a", "profile-a", note.content),
  ).rejects.toThrow("scope mismatch");
});
