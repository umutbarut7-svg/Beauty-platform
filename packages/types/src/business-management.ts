import type { MvpApiClient } from "./mvp-client.js";
import { resourceId } from "./finance/financial-cash.js";

type Api = Pick<MvpApiClient, "request">;
type RecordId = { id: string };
export type Category = RecordId & { name: string; isActive: boolean };
export type LocationFields = {
  name: string;
  address: string;
  city: string;
  district?: string;
  isActive: boolean;
};
export type Location = RecordId & LocationFields;
export type StaffFields = {
  firstName: string;
  lastName: string;
  displayName: string;
  title?: string;
  isActive: boolean;
  acceptsBookings: boolean;
  locationIds: string[];
};
export type Staff = RecordId &
  Omit<StaffFields, "locationIds" | "title"> & {
    title: string | null;
    userId: string | null;
    locations: Array<{ locationId: string }>;
    services: Array<{ serviceId: string }>;
  };
export type ServiceFields = {
  categoryId: string;
  name: string;
  price: string;
  currency: string;
  durationMinutes: number;
  isActive: boolean;
  isBookable: boolean;
};
export type Service = RecordId &
  Omit<ServiceFields, "categoryId"> & {
    categoryId: string | null;
  };

function id(value: string) {
  if (!resourceId(value)) throw new Error("Geçersiz işletme kaydı.");
  return value;
}

function base(businessId: string) {
  return "/businesses/" + id(businessId);
}

export async function load(api: Api, businessId: string) {
  const path = base(businessId);
  const [locations, staff, categories, services] = await Promise.all([
    api.request<Location[]>(path + "/locations"),
    api.request<Staff[]>(path + "/staff"),
    api.request<Category[]>(path + "/service-categories"),
    api.request<Service[]>(path + "/services"),
  ]);
  return { locations, staff, categories, services };
}

function save<T extends RecordId>(
  api: Api,
  path: string,
  recordId: string | undefined,
  input: object,
) {
  return api.request<T>(
    recordId ? path + "/" + id(recordId) : path,
    recordId ? "PATCH" : "POST",
    input,
  );
}

export const saveLocation = (
  api: Api,
  businessId: string,
  recordId: string | undefined,
  input: LocationFields,
) => save<Location>(api, base(businessId) + "/locations", recordId, input);

export const saveStaff = (
  api: Api,
  businessId: string,
  recordId: string | undefined,
  input: StaffFields,
) =>
  save<Staff>(api, base(businessId) + "/staff", recordId, {
    ...input,
    locationIds: input.locationIds.map(id),
  });

export const saveCategory = (
  api: Api,
  businessId: string,
  recordId: string | undefined,
  input: Omit<Category, "id">,
) =>
  save<Category>(
    api,
    base(businessId) + "/service-categories",
    recordId,
    input,
  );

export const saveService = (
  api: Api,
  businessId: string,
  recordId: string | undefined,
  input: ServiceFields,
) =>
  save<Service>(api, base(businessId) + "/services", recordId, {
    ...input,
    categoryId: id(input.categoryId),
    price: input.price.trim().replace(",", "."),
  });

export async function setStaffService(
  api: Api,
  businessId: string,
  staffId: string,
  serviceId: string,
  assigned: boolean,
) {
  await api.request(
    base(businessId) + "/staff/" + id(staffId) + "/services/" + id(serviceId),
    assigned ? "POST" : "DELETE",
  );
}

export const teamRoles = ["STAFF", "MANAGER", "BUSINESS_ADMIN"] as const;
export type TeamRole = (typeof teamRoles)[number];
type MemberRole = TeamRole | "BUSINESS_OWNER";
export type Member = {
  id: string;
  role: MemberRole;
  user: { id: string; email: string };
};

export const roleLabels: Record<MemberRole, string> = {
  STAFF: "Personel",
  MANAGER: "İşletme yöneticisi",
  BUSINESS_ADMIN: "İşletme admini",
  BUSINESS_OWNER: "İşletme sahibi",
};

export function manageableTeamMembers(team: {
  members: Member[];
  actorId: string;
  canManage: boolean;
}) {
  return team.canManage
    ? team.members.filter(
        (member) =>
          member.role !== "BUSINESS_OWNER" && member.user.id !== team.actorId,
      )
    : [];
}

export async function loadTeam(api: Api, businessId: string) {
  const path = base(businessId) + "/members";
  const [members, membership] = await Promise.all([
    api.request<Member[]>(path),
    api.request<{ role: MemberRole | "SUPER_ADMIN"; userId: string }>(
      path + "/me",
    ),
  ]);
  return {
    members,
    actorId: membership.userId,
    canManage: ["BUSINESS_OWNER", "BUSINESS_ADMIN", "SUPER_ADMIN"].includes(
      membership.role,
    ),
  };
}

export async function addTeamMember(
  api: Api,
  businessId: string,
  email: string,
  role: TeamRole,
) {
  await api.request(base(businessId) + "/members", "POST", {
    email: email.trim(),
    role,
  });
}

export async function updateTeamRole(
  api: Api,
  businessId: string,
  memberId: string,
  role: TeamRole,
) {
  await api.request(base(businessId) + "/members/" + id(memberId), "PATCH", {
    role,
  });
}

export async function revokeTeamMember(
  api: Api,
  businessId: string,
  memberId: string,
) {
  await api.request(base(businessId) + "/members/" + id(memberId), "DELETE");
}

export async function linkStaffUser(
  api: Api,
  businessId: string,
  staffId: string,
  userId: string,
) {
  await api.request(base(businessId) + "/staff/" + id(staffId), "PATCH", {
    userId: id(userId),
  });
}

export function patchStaff(
  api: Api,
  businessId: string,
  staffId: string,
  input: Partial<StaffFields>,
) {
  const { locationIds, ...fields } = input;
  return save<Staff>(api, base(businessId) + "/staff", id(staffId), {
    ...fields,
    ...(locationIds === undefined ? {} : { locationIds: locationIds.map(id) }),
  });
}
