import { expect, it } from "vitest";
import {
  initialPassportView,
  passportConsultationArea,
  passportView,
} from "./passport-view";
it("hands off only an explicitly selected supported area from Passport", () => {
  expect(["HAIR", "SKIN", "NAIL"].map(passportConsultationArea)).toEqual([
    "hair",
    "skin",
    "nail",
  ]);
  for (const invalid of [
    "hair",
    "MEDICAL",
    undefined,
    null,
    { area: "HAIR", photoId: "private" },
  ])
    expect(passportConsultationArea(invalid)).toBeNull();
});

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

it("keeps the program section independent, closes a gallery and rejects photo actions", () => {
  const photos = passportView(initialPassportView, {
    type: "section",
    section: "photos",
  });
  const opened = passportView(photos, { type: "record", id: "a" });
  const program = passportView(opened, { type: "section", section: "program" });
  expect(program).toEqual({ section: "program" });
  expect(passportView(program, { type: "record", id: "a" })).toEqual(program);
  expect(passportView(program, { type: "openPhoto", id: "a" })).toEqual(
    program,
  );
  expect(passportView(program, { type: "closePhoto", id: "a" })).toEqual(
    program,
  );
  expect(passportView(program, { type: "section", section: "photos" })).toEqual(
    photos,
  );
});

it("clears private record selection on reload without resetting the program section", () => {
  const expanded = passportView(initialPassportView, {
    type: "record",
    id: "a",
  });
  const opened = passportView(expanded, { type: "openPhoto", id: "a" });
  expect(passportView(opened, { type: "clearRecords" })).toEqual(
    initialPassportView,
  );
  expect(
    passportView({ section: "program" }, { type: "clearRecords" }),
  ).toEqual({ section: "program" });
});
