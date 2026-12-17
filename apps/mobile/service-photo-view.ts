import { portfolio, type MvpCatalog } from "@beauty-platform/types";

type Item = MvpCatalog["services"][number];

/** One real, approved option may illustrate a group, never a generated picture. */
export function groupPhoto(rows: readonly Item[]) {
  for (const row of rows) {
    const photo = portfolio.sample(row.catalogPhotoUrl);
    if (photo?.kind === "Fotoğraf") return { url: photo.url, name: row.name };
  }
  return undefined;
}
