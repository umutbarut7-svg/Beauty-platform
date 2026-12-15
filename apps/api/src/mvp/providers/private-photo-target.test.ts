import { expect, it, vi } from "vitest";
import { PrivatePhotoStore } from "./private-photo-store.js";
const send = vi.hoisted(() => vi.fn());
vi.mock("sharp", () => ({ default: vi.fn() }));
vi.mock("@aws-sdk/client-s3", () => ({
  S3Client: class {
    send = send;
  },
  GetBucketVersioningCommand: class {},
  GetPublicAccessBlockCommand: class {},
}));
it("does not transfer a cached privacy decision to a different S3 bucket", async () => {
  vi.stubEnv("MVP_S3_ENABLED", "true");
  vi.stubEnv("MVP_S3_TEST_ENDPOINT", "");
  vi.stubEnv("MVP_S3_BUCKET", "private-a");
  vi.stubEnv("AWS_REGION", "eu-north-1");
  try {
    send
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({
        PublicAccessBlockConfiguration: {
          BlockPublicAcls: true,
          BlockPublicPolicy: true,
          IgnorePublicAcls: true,
          RestrictPublicBuckets: true,
        },
      });
    const store = new PrivatePhotoStore();
    await store.assertPrivateBucket();
    vi.stubEnv("MVP_S3_BUCKET", "private-b");
    await expect(store.assertPrivateBucket()).rejects.toThrow(
      "PRIVATE_STORAGE_CONFIGURATION_INVALID",
    );
    expect(send).toHaveBeenCalledTimes(2);
  } finally {
    vi.unstubAllEnvs();
  }
});
