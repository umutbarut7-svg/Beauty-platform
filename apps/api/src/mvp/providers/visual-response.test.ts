import { it, expect } from "vitest";
import { visualResponse } from "./visual-response.js";
const message = {
  type: "message",
  status: "completed",
  role: "assistant",
  content: [{ type: "output_text", text: '{"example":true}' }],
};
const valid = {
  model: "fixture",
  status: "completed",
  output: [{ type: "reasoning" }, message],
};
it("uses the returned model only after matching the pinned request", () => {
  expect(visualResponse(valid, "fixture")).toEqual({
    model: "fixture",
    plan: { example: true },
  });
});
it.each([undefined, null, "", "other", ["fixture"], 1])(
  "rejects unverifiable model %j",
  (model) => {
    expect(() => visualResponse({ ...valid, model }, "fixture")).toThrow(
      "VISUAL_MODEL_UNVERIFIED",
    );
  },
);
it("does not merge partial, refused or conflicting answers", () => {
  for (const output of [
    [],
    [message, message],
    [{ ...message, role: "user" }],
    [{ ...message, status: "incomplete" }],
    [{ ...message, content: [...message.content, { type: "refusal" }] }],
    [{ type: "function_call" }, message],
    [null],
  ])
    expect(() => visualResponse({ ...valid, output }, "fixture")).toThrow(
      /VISUAL_/,
    );
  expect(() => visualResponse({ ...valid, error: {} }, "fixture")).toThrow(
    /VISUAL_/,
  );
});
