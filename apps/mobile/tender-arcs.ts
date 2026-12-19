// Display geometry only. Amounts and refunds always come from the validated ledger.
export function tenderArcs(
  parts: readonly { method: string | null; share: number }[],
) {
  const sum = parts.reduce((a, p) => a + p.share, 0);
  if (
    !Number.isFinite(sum) ||
    Math.abs(sum - 1) > 0.00001 ||
    parts.some((p) => p.share < 0 || p.share > 1)
  )
    return [];
  let start = 0;
  return parts.flatMap(({ method, share }) => {
    const span = (360 * share) / sum;
    const arcs = [{ method, start, span: Math.min(180, span) }];
    if (span > 180) arcs.push({ method, start: start + 180, span: span - 180 });
    start += span;
    return arcs.filter((a) => a.span > 0);
  });
}
