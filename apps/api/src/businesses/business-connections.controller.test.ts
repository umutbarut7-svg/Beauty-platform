import { ForbiddenException } from "@nestjs/common";
import { expect, it, vi } from "vitest";
import { BusinessConnectionsController } from "./business-connections.controller.js";
import type { BusinessesService } from "./businesses.service.js";

it("withholds the connections registry when the selected business is unavailable to the account", async () => {
  const user = {
    id: "actor",
    email: "actor@example.test",
    role: "CUSTOMER",
  } as const;
  const getBusiness = vi.fn().mockRejectedValue(new ForbiddenException());
  const controller = new BusinessConnectionsController({
    getBusiness,
  } as unknown as BusinessesService);
  await expect(controller.get(user, "other")).rejects.toBeInstanceOf(
    ForbiddenException,
  );
  expect(getBusiness).toHaveBeenCalledWith(user, "other");
  getBusiness.mockResolvedValue({ id: "own" });
  expect(await controller.get(user, "own")).toMatchObject({
    businessId: "own",
    workflows: expect.arrayContaining(["accounting", "assistant"]),
    external: expect.arrayContaining(["externalPayments"]),
  });
});
