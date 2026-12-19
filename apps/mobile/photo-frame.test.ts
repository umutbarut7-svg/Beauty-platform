import { expect, it } from "vitest";
import { checkConsultationFrame, PhotoPreparationError } from "./photo-upload";
it("blocks thumbnails, tiny crops and strips before sending an image", () => {
  for (const [w, h] of [
    [319, 960],
    [4000, 320],
    [0, 900],
    [1920, NaN],
  ] as const)
    expect(() => checkConsultationFrame(w, h)).toThrow(PhotoPreparationError);
});
it("accepts adequate landscape and portrait frame sizes without claiming analysis", () => {
  expect(() => checkConsultationFrame(4032, 3024)).not.toThrow();
  expect(() => checkConsultationFrame(320, 640)).not.toThrow();
});
