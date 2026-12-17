import { describe, expect, it } from "vitest";
import { avatarPublication, publicAvatar } from "./staff-public-avatar.js";
const photo = "https://media.example.org/staff.jpg";
describe("separate staff portrait publication", () => {
  it("requires explicit approval for an actual public HTTPS image", () => {
    for (const url of [
      photo,
      "https://instagram.com/p/abc",
      "https://media.example.org/staff.jpg?token=secret",
      "https://private.local/staff.jpg",
    ]) {
      expect(() => avatarPublication(url, false, "owner", false)).toThrow(
        "STAFF_AVATAR_PUBLICATION_APPROVAL_REQUIRED",
      );
    }
    for (const url of [
      "https://instagram.com/p/abc",
      "https://media.example.org/staff.jpg?token=secret",
      "https://private.local/staff.jpg",
      "http://media.example.org/staff.jpg",
    ]) {
      expect(() => avatarPublication(url, true, "owner", false)).toThrow();
    }
    expect(() => avatarPublication(photo, true, "", false)).toThrow();
    expect(avatarPublication(photo, true, "owner", false)).toMatchObject({
      publicAvatarUrl: photo,
      publicAvatarApprovedBy: "owner",
      publicAvatarApprovedAt: expect.any(Date),
    });
  });
  it("clears permission on removal, reassignment or deactivation", () => {
    expect(avatarPublication(undefined, undefined, "owner", false)).toEqual({});
    expect(avatarPublication(null, undefined, "owner", false)).toEqual({
      publicAvatarUrl: null,
      publicAvatarApprovedAt: null,
      publicAvatarApprovedBy: null,
    });
    expect(avatarPublication(undefined, undefined, "owner", true)).toEqual(
      avatarPublication(null, undefined, "owner", false),
    );
    expect(() => avatarPublication(photo, true, "owner", true)).toThrow();
  });
  it("exposes only the approved portrait of a verified business, not approval metadata", () => {
    const saved = avatarPublication(photo, true, "owner", false);
    expect(publicAvatar(saved, true)).toBe(photo);
    expect(publicAvatar(saved, false)).toBeUndefined();
    expect(
      publicAvatar({ ...saved, publicAvatarApprovedBy: null }, true),
    ).toBeUndefined();
    expect(
      publicAvatar({ ...saved, publicAvatarApprovedAt: null }, true),
    ).toBeUndefined();
    expect(
      publicAvatar(
        {
          ...saved,
          publicAvatarUrl: "https://media.example.org/staff.jpg?token=secret",
        },
        true,
      ),
    ).toBeUndefined();
    expect(publicAvatar({}, true)).toBeUndefined();
  });
});
