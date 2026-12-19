import type { MvpApiClient } from "./mvp-client.js";
import type { VisualArea, VisualPhotoPurpose } from "./mvp-visual.js";
import { activeWindow } from "./visual-report-read.js";
import { confirmWithdrawal } from "./visual-upload-consent.js";

export type VisualPermission = {
  id: string;
  area: VisualArea;
  purpose: VisualPhotoPurpose;
  reusable: boolean;
  createdAt: string;
  expiresAt: string;
};
export type VisualPermissionPage = {
  area: VisualArea;
  items: VisualPermission[];
  nextCursor: string | null;
};
const id = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v);
const date = (v: unknown): v is string =>
  typeof v === "string" && activeWindow(v, Number.NEGATIVE_INFINITY);
const invalid = () => new Error("Fotoğraf izinleri doğrulanamadı.");

export function parseVisualPermissionPage(
  raw: unknown,
  area: VisualArea,
  now = Date.now(),
): VisualPermissionPage {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw invalid();
  const response = raw as VisualPermissionPage;
  if (
    response.area !== area ||
    !Array.isArray(response.items) ||
    response.items.length > 50 ||
    (response.nextCursor !== null &&
      (!id(response.nextCursor) ||
        response.items.length !== 50 ||
        response.items[49]?.id !== response.nextCursor))
  )
    throw invalid();
  const seen = new Set<string>();
  const items: VisualPermission[] = [];
  let previous: VisualPermission | undefined;
  for (const row of response.items) {
    if (
      !row ||
      row.area !== area ||
      !id(row.id) ||
      seen.has(row.id) ||
      !["SELF_ANALYSIS", "DESIRED_LOOK"].includes(row.purpose) ||
      typeof row.reusable !== "boolean" ||
      (row.purpose === "DESIRED_LOOK" && row.reusable) ||
      !date(row.createdAt) ||
      !date(row.expiresAt) ||
      Date.parse(row.createdAt) >= Date.parse(row.expiresAt) ||
      (previous &&
        (Date.parse(previous.createdAt) < Date.parse(row.createdAt) ||
          (Date.parse(previous.createdAt) === Date.parse(row.createdAt) &&
            previous.id <= row.id)))
    )
      throw invalid();
    seen.add(row.id);
    previous = row;
    if (!activeWindow(row.expiresAt, now)) continue;
    const { id: grantId, purpose, reusable, createdAt, expiresAt } = row;
    items.push({ id: grantId, area, purpose, reusable, createdAt, expiresAt });
  }
  return { area, items, nextCursor: response.nextCursor };
}
export async function readVisualPermissionPage(
  api: Pick<MvpApiClient, "request">,
  area: VisualArea,
  after?: string,
) {
  if (after !== undefined && !id(after)) throw invalid();
  const path =
    "/mvp/v1/photos/consents/page?area=" +
    area +
    (after ? "&after=" + encodeURIComponent(after) : "");
  const page = parseVisualPermissionPage(await api.request(path), area);
  if (
    after &&
    (page.nextCursor === after || page.items.some((row) => row.id === after))
  )
    throw invalid();
  return page;
}
// A page belongs to the same read traversal. Do not silently deduplicate or
// accept a changed sort order: force a fresh read before a destructive action.
export function appendVisualPermissionPage(
  previous: VisualPermissionPage,
  next: VisualPermissionPage,
  now = Date.now(),
): VisualPermissionPage {
  const last = previous.items.at(-1);
  if (
    !previous.nextCursor ||
    previous.area !== next.area ||
    next.nextCursor === previous.nextCursor ||
    next.items.some(
      (row) =>
        row.id === previous.nextCursor ||
        previous.items.some((old) => old.id === row.id) ||
        (last &&
          (Date.parse(row.createdAt) > Date.parse(last.createdAt) ||
            (Date.parse(row.createdAt) === Date.parse(last.createdAt) &&
              row.id >= last.id))),
    )
  )
    throw invalid();
  return {
    area: next.area,
    items: [...previous.items, ...next.items].filter((row) =>
      activeWindow(row.expiresAt, now),
    ),
    nextCursor: next.nextCursor,
  };
}
export async function withdrawVisualPermission(
  api: Pick<MvpApiClient, "request">,
  permission: VisualPermission,
) {
  if (
    !id(permission.id) ||
    !["HAIR", "SKIN", "NAIL"].includes(permission.area) ||
    !["SELF_ANALYSIS", "DESIRED_LOOK"].includes(permission.purpose) ||
    !activeWindow(permission.expiresAt)
  )
    throw invalid();
  await confirmWithdrawal(() =>
    api.request(
      "/mvp/v1/photos/consents/" +
        encodeURIComponent(permission.id) +
        "/withdraw",
      "POST",
    ),
  );
}
