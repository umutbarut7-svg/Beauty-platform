import { expect, it } from "vitest";
import {
  openingConfirmed,
  requiresOpeningConfirmation,
} from "./opening-confirmation";

it("keeps zero-balance catalogue creation separate from a physical count", () => {
  expect(requiresOpeningConfirmation([{ openingQuantity: "0" }], false)).toBe(
    false,
  );
  expect(
    requiresOpeningConfirmation([{ openingQuantity: "0.125" }], false),
  ).toBe(true);
  expect(requiresOpeningConfirmation([{ openingQuantity: "0" }], true)).toBe(
    true,
  );
});

it("invalidates physical confirmation when the source or session scope changes", () => {
  const confirmation = { scope: "owner:business-a", source: "draft-a" };
  expect(
    openingConfirmed(undefined, confirmation.scope, confirmation.source),
  ).toBe(false);
  expect(
    openingConfirmed(confirmation, confirmation.scope, confirmation.source),
  ).toBe(true);
  expect(
    openingConfirmed(confirmation, "owner:business-b", confirmation.source),
  ).toBe(false);
  expect(openingConfirmed(confirmation, confirmation.scope, "draft-b")).toBe(
    false,
  );
});
