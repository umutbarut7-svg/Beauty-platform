import { expect, it } from "vitest";
import type { MvpCatalog } from "@beauty-platform/types";
import { groupPhoto } from "./service-photo-view";
type Item = MvpCatalog["services"][number];
const row = (id: string, photo: string | null): Item => ({
  id,
  name: id,
  price: "70",
  currency: "TRY",
  durationMinutes: 65,
  catalogPhotoUrl: photo,
});
it("only uses an actual published image for a currently visible option", () => {
  const first = row("Silver", null);
  const second = row("Gold", "https://media.example.org/gold.jpg");
  expect(groupPhoto([first, second])).toEqual({
    url: second.catalogPhotoUrl,
    name: "Gold",
  });
  expect(groupPhoto([first])).toBeUndefined();
});
it("does not use social links, private or signed URL guesses, or stock photos", () => {
  expect(
    groupPhoto([
      row("a", "https://instagram.com/p/abc"),
      row("b", "https://media.example.org/a.jpg?token=abc"),
      row("c", "https://internal.local/a.jpg"),
    ]),
  ).toBeUndefined();
});
