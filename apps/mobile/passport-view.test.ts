import { expect, it } from "vitest";
import { initialPassportView, passportView } from "./passport-view";

it("opens private photos only after a deliberate result selection", () => {
  const initial = initialPassportView;
  expect(passportView(initial, { type: "openPhoto", id: "a" })).toEqual(
    initial,
  );
  const record = passportView(initial, { type: "record", id: "a" });
  expect(record.photoId).toBeUndefined();
  const opened = passportView(record, { type: "openPhoto", id: "a" });
  expect(opened.photoId).toBe("a");
  expect(
    passportView(opened, { type: "record", id: "b" }).photoId,
  ).toBeUndefined();
  const photos = passportView(opened, { type: "section", section: "photos" });
  expect(photos.photoId).toBeUndefined();
  expect(passportView(photos, { type: "record", id: "b" }).photoId).toBe("b");
});
it("closes a gallery on section changes and ignores stale result close events", () => {
  const photos = passportView(initialPassportView, {
    type: "section",
    section: "photos",
  });
  const first = passportView(photos, { type: "record", id: "a" });
  const second = passportView(first, { type: "record", id: "b" });
  expect(passportView(second, { type: "closePhoto", id: "a" })).toEqual(second);
  expect(
    passportView(second, { type: "closePhoto", id: "b" }).photoId,
  ).toBeUndefined();
  const products = passportView(second, {
    type: "section",
    section: "products",
  });
  expect(products).toEqual({ section: "products" });
  expect(
    passportView(products, { type: "section", section: "photos" }).photoId,
  ).toBeUndefined();
});
