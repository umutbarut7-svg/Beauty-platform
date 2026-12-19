import { expect, it, vi } from "vitest";
import { crmNameMatchIds, foldCrmName } from "./crm-search.js";
it("folds Turkish name characters but leaves original names untouched", () => {
  expect(foldCrmName("IŞIĞIN İÇİN ÖZÜ")).toBe("isigin icin ozu");
  expect(foldCrmName("Şiğül")).toBe("sigul");
  expect(foldCrmName("A_%")).toBe("a_%");
});
it("bounds tenant-scoped literal partial-name lookups and skips contact queries", async () => {
  const $queryRaw = vi.fn().mockResolvedValue([{ id: "c" }]);
  await expect(
    crmNameMatchIds({ $queryRaw } as never, "b", "a_% ŞI"),
  ).resolves.toEqual(["c"]);
  expect($queryRaw.mock.calls[0]).toContain("b");
  expect(JSON.stringify($queryRaw.mock.calls[0])).toContain("a_%");
  await expect(
    crmNameMatchIds({ $queryRaw } as never, "b", "555123"),
  ).resolves.toEqual([]);
  expect($queryRaw).toHaveBeenCalledTimes(1);
  $queryRaw.mockResolvedValueOnce(
    Array.from({ length: 1001 }, (_, i) => ({ id: String(i) })),
  );
  await expect(
    crmNameMatchIds({ $queryRaw } as never, "b", "ad"),
  ).rejects.toThrow(/geniş/);
});
