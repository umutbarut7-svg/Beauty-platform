import { describe, expect, it } from "vitest";
import { groupPhoto } from "./service-photo-view";
const model = (id: string, catalogPhotoUrl?: string) => ({
  id,
  name: id,
  catalogPhotoUrl,
  price: "50",
  currency: "TRY",
  durationMinutes: 30,
});
const a = model("A", "https://example.com/a.jpg");
const b = model("B", "https://example.com/b.jpg");
describe("published model thumbnail", () => {
  it("uses the selected model even when a sibling is first", () => {
    expect(groupPhoto([a, b], b)).toEqual({
      name: "B",
      url: b.catalogPhotoUrl,
    });
    expect(groupPhoto([b])).toEqual({ name: "B", url: b.catalogPhotoUrl });
  });
  it("never borrows an image for a missing or revoked selection", () => {
    expect(groupPhoto([a], b)).toBeUndefined();
    expect(groupPhoto([a, model("B")], b)).toBeUndefined();
    expect(
      groupPhoto([a, model("B", "https://instagram.com/p/example")], b),
    ).toBeUndefined();
  });
});
