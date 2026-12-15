import { it, expect } from "vitest";
import { publication, sample } from "./portfolio.js";
it("only accepts deliberate publication of supported links and allows withdrawal", () => {
  const post = "https://www.instagram.com/reel/Test123/";
  expect(() => publication(post, false)).toThrow();
  expect(publication(post + " " + post, true).portfolioLinks).toEqual([post]);
  expect(publication("", false)).toEqual({ portfolioLinks: [] });
  expect(sample("https://images.example.org/salon.webp")?.kind).toBe(
    "Fotoğraf",
  );
  expect(sample(post)?.kind).toBe("Instagram");
  for (const url of [
    "https://instagram.com.evil.org/p/Test/",
    "https://127.0.0.1/a.jpg",
    "https://user:secret@host.org/x.png",
    "https://photos.example.org/x.jpg?private=key",
    "javascript:alert(1)",
    "https://www.youtube.com/redirect",
  ])
    expect(sample(url)).toBeNull();
});
