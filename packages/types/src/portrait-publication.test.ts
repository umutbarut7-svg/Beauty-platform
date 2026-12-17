import { describe, expect, it } from "vitest";
import { portraitPublication } from "./portfolio.js";

describe("portrait publication", () => {
  it("requires distinct consent and a direct public HTTPS photo", () => {
    const photo = "https://media.example.org/expert.jpg";
    expect(portraitPublication(" " + photo + " ", true)).toEqual({
      publicAvatarUrl: photo,
      avatarPublicationApproved: true,
    });
    expect(() => portraitPublication(photo, false)).toThrow();
    for (const url of [
      "https://instagram.com/p/abc",
      photo + "?token=private",
      "https://private.local/photo.jpg",
      "http://media.example.org/photo.jpg",
    ])
      expect(() => portraitPublication(url, true)).toThrow();
  });
  it("removes the portrait without requiring a new approval", () => {
    expect(portraitPublication(" ", false)).toEqual({ publicAvatarUrl: null });
  });
});
