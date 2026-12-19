import { expect, it, vi, afterEach } from "vitest";
import { passportGallery, type PassportGalleryState } from "./mvp-visual.js";
afterEach(() => {
  vi.useRealTimers();
});
function fixture() {
  const request = vi.fn();
  let state: PassportGalleryState | undefined;
  const gallery = passportGallery({ request }, "result", (x) => {
    state = x;
  });
  const expiresAt = new Date(Date.now() + 1000).toISOString();
  const item = {
    id: "mine",
    createdAt: new Date().toISOString(),
    expiresAt,
    side: null,
  };
  const frame = { photoId: "mine", expiresAt, jpeg: "/9j/AA==" };
  const page = { available: true, items: [item] };
  return { request, gallery, state: () => state, item, frame, page };
}
it("uses explicit preview and consent before pairing a photo and forgets it at expiry", async () => {
  vi.useFakeTimers();
  const { request, gallery, state, item, frame, page } = fixture();
  request
    .mockResolvedValueOnce(page)
    .mockResolvedValueOnce(frame)
    .mockResolvedValueOnce({ linked: true })
    .mockResolvedValueOnce({ ...page, items: [{ ...item, side: "BEFORE" }] })
    .mockResolvedValueOnce(frame);
  await gallery.load();
  await gallery.load({ photo: item, side: "BEFORE" });
  expect(request).toHaveBeenCalledTimes(1);
  await gallery.choose("mine");
  await gallery.load({ photo: item, side: "BEFORE" });
  expect(request).toHaveBeenCalledWith(
    "/mvp/v1/passport/result/photos/mine/link",
    "POST",
    { accepted: true, side: "BEFORE" },
  );
  expect(state()?.frames[0]).toMatchObject({
    side: "BEFORE",
    uri: "data:image/jpeg;base64," + frame.jpeg,
  });
  vi.advanceTimersByTime(1001);
  expect(state()?.frames).toEqual([]);
  expect(state()?.open).toBe(false);
});
it("rejects crossed image responses and drops pending reads after close", async () => {
  const { request, gallery, state, frame, page } = fixture();
  request
    .mockResolvedValueOnce(page)
    .mockResolvedValueOnce({ ...frame, photoId: "other" });
  await gallery.load();
  await gallery.choose("mine");
  expect(state()?.frames).toEqual([]);
  request.mockResolvedValueOnce(page).mockResolvedValueOnce(frame);
  await gallery.load();
  const read = gallery.choose("mine");
  gallery.close();
  await read;
  expect(state()?.open).toBe(false);
  expect(state()?.frames).toEqual([]);
});
