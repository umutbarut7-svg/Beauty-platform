import { afterEach, describe, expect, it, vi } from "vitest";
import { prepareWebPhoto } from "../photo-upload";

const jpeg = () =>
  new Blob([Uint8Array.from([255, 216, 255, 224])], { type: "image/jpeg" });

function browserFrame(width: number, height: number) {
  class DecodedImage {
    naturalWidth = width;
    naturalHeight = height;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set src(value: string) {
      if (value) queueMicrotask(() => this.onload?.());
    }
  }
  const context = { fillStyle: "", fillRect: vi.fn(), drawImage: vi.fn() };
  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => context),
    toBlob: vi.fn((resolve: (value: Blob) => void) => resolve(jpeg())),
  };
  vi.stubGlobal("Image", DecodedImage);
  vi.stubGlobal("document", { createElement: vi.fn(() => canvas) });
  const revoke = vi.spyOn(URL, "revokeObjectURL");
  return { canvas, revoke };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("decoded web consultation frame", () => {
  it("rejects actual decoded pixels below 320 before allocating or encoding a JPEG", async () => {
    const { canvas, revoke } = browserFrame(1600, 319);
    await expect(
      prepareWebPhoto(
        { uri: "blob:test", file: jpeg() },
        {
          requireConsultationFrame: true,
        },
      ),
    ).rejects.toThrow("320 piksel");
    expect(canvas.getContext).not.toHaveBeenCalled();
    expect(canvas.toBlob).not.toHaveBeenCalled();
    expect(revoke).toHaveBeenCalledTimes(1);
    expect(canvas.width).toBe(1);
    expect(canvas.height).toBe(1);
  });

  it("accepts a decoded frame at the exact 320-pixel normalized boundary", async () => {
    const { canvas, revoke } = browserFrame(3200, 640);
    const result = await prepareWebPhoto(
      { uri: "blob:test", file: jpeg() },
      {
        requireConsultationFrame: true,
      },
    );
    expect(result.type).toBe("image/jpeg");
    expect(canvas.toBlob).toHaveBeenCalledTimes(1);
    expect(revoke).toHaveBeenCalledTimes(1);
  });
});
