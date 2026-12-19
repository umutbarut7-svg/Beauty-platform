import { Fragment, type ReactNode } from "react";

// Keyed siblings retain their consent, selected goal and unsaved care draft
// when focus moves from the verified report to the care calendar.
export function ConsultationLayout({
  reportFirst,
  tools,
  visual,
}: {
  reportFirst: boolean;
  tools: ReactNode;
  visual: ReactNode;
}) {
  const care = <Fragment key="care">{tools}</Fragment>;
  const report = <Fragment key="report">{visual}</Fragment>;
  return <>{reportFirst && visual ? [report, care] : [care, report]}</>;
}
