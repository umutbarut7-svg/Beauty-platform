import { expect, it, vi } from "vitest";
import {
  manageableTeamMembers,
  revokeTeamMember,
  saveService,
  type ServiceFields,
  type Member,
} from "./business-management.js";

it("limits membership actions to other non-owner members and routes revocation through the scoped endpoint", async () => {
  const members: Member[] = [
    {
      id: "owner",
      role: "BUSINESS_OWNER",
      user: { id: "owner-user", email: "owner@example.com" },
    },
    {
      id: "admin",
      role: "BUSINESS_ADMIN",
      user: { id: "admin-user", email: "admin@example.com" },
    },
    {
      id: "staff",
      role: "STAFF",
      user: { id: "staff-user", email: "staff@example.com" },
    },
  ];
  expect(
    manageableTeamMembers({ members, canManage: true, actorId: "admin-user" }),
  ).toEqual([members[2]]);
  expect(
    manageableTeamMembers({ members, canManage: false, actorId: "staff-user" }),
  ).toEqual([]);
  const request = vi.fn();
  await revokeTeamMember({ request }, "salon", "staff");
  expect(request).toHaveBeenCalledExactlyOnceWith(
    "/businesses/salon/members/staff",
    "DELETE",
  );
  await expect(
    revokeTeamMember({ request }, "salon", "../owner"),
  ).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(1);
});

it("updates descriptions on existing services without requiring a category migration", async () => {
  const request = vi.fn();
  const fields: ServiceFields = {
    categoryId: "",
    name: "Saç bakımı",
    description: "Nem desteği",
    price: "99,50",
    currency: "TRY",
    durationMinutes: 45,
    isActive: true,
    isBookable: true,
  };
  await saveService({ request }, "salon", "legacy-service", fields);
  expect(request).toHaveBeenCalledExactlyOnceWith(
    "/businesses/salon/services/legacy-service",
    "PATCH",
    { ...fields, categoryId: undefined, price: "99.50" },
  );
  expect(() => saveService({ request }, "salon", undefined, fields)).toThrow();
  expect(request).toHaveBeenCalledTimes(1);
});
