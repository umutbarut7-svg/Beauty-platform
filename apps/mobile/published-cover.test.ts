import { expect, it } from "vitest";
import { catalogueCover, coverHeight } from "./published-cover";

it("uses only the current publication and never revives a removed discovery cover", () => {
  const cover = "https://images.example.test/cover.jpg";
  const logo = "https://images.example.test/logo.jpg";
  expect(catalogueCover({ coverImageUrl: cover, logoUrl: logo })).toBe(cover);
  expect(catalogueCover({ coverImageUrl: null, logoUrl: logo })).toBe(logo);
  expect(
    catalogueCover({ coverImageUrl: null, logoUrl: null }),
  ).toBeUndefined();
  expect(
    catalogueCover({ coverImageUrl: "file:///private.jpg" }),
  ).toBeUndefined();
});

it("keeps loaded photographs visible on phones and bounded on large screens", () => {
  expect(coverHeight(320, 2.4)).toBe(133);
  expect(coverHeight(320, 1.85)).toBe(173);
  expect(coverHeight(760, 1.85)).toBe(330);
  expect(coverHeight(80, 2.4)).toBe(112);
  expect(coverHeight(NaN, 0)).toBe(173);
});
