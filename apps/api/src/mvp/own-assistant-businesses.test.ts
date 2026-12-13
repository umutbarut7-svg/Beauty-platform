import { describe, it, expect, vi } from "vitest";
import { MvpService } from "./mvp.service.js";
const user = { id: "u", role: "CUSTOMER" as const, email: "u@example.test" };
describe("own assistant businesses", () => {
  it("only returns unique active public linked profiles with minimal fields", async () => {
    vi.stubEnv("STAGE33_MVP_ENABLED", "true");
    try {
      const row = (businessId: string) => ({
        businessId,
        business: { name: "Salon", timezone: "Europe/Istanbul" },
      });
      const findMany = vi
        .fn()
        .mockResolvedValue([row("b"), row("ambiguous"), row("ambiguous")]);
      const service = new MvpService(
        { businessCustomer: { findMany } } as never,
        {} as never,
        {} as never,
      );
      await expect(
        service.ownAssistantBusinesses({ ...user, role: "STAFF" }),
      ).rejects.toMatchObject({ status: 403 });
      expect(findMany).not.toHaveBeenCalled();
      expect(await service.ownAssistantBusinesses(user)).toEqual({
        actorId: "u",
        items: [
          { businessId: "b", name: "Salon", timezone: "Europe/Istanbul" },
        ],
      });
      expect(findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            userCustomer: { userId: "u" },
            archivedAt: null,
            mergedIntoId: null,
            business: { status: "ACTIVE", isPublic: true },
          },
          take: 101,
        }),
      );
      findMany.mockResolvedValue(
        Array.from({ length: 101 }, (_, i) => row("b" + i)),
      );
      await expect(service.ownAssistantBusinesses(user)).rejects.toMatchObject({
        status: 409,
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
