import { expect, it } from "vitest";
import type { ReactElement, ReactNode } from "react";
import { ConsultationLayout } from "./ConsultationLayout";

function panels(reportFirst: boolean, visual: ReactNode) {
  const node = ConsultationLayout({ reportFirst, visual, tools: "calendar" });
  return (node.props.children as ReactElement<{ children: ReactNode }>[]).map(
    ({ key, props }) => [key, props.children],
  );
}

it("puts the selected report first without changing either panel's identity", () => {
  expect(panels(false, "hair-report")).toEqual([
    ["care", "calendar"],
    ["report", "hair-report"],
  ]);
  expect(panels(true, "hair-report")).toEqual([
    ["report", "hair-report"],
    ["care", "calendar"],
  ]);
});

it("retains the care tools when a visual area is not rendered", () => {
  expect(panels(true, null)).toEqual([
    ["care", "calendar"],
    ["report", null],
  ]);
});
