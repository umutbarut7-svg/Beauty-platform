import { portfolio } from "@beauty-platform/types";

// The approval record is internal. Only a currently approved, valid list may
// cross a customer-facing catalogue boundary.
export function publicPortfolio(row: {
  portfolioLinks?: unknown;
  portfolioApprovedAt?: Date | null;
  portfolioApprovedBy?: string | null;
}) {
  if (
    !(row.portfolioApprovedAt instanceof Date) ||
    !Number.isFinite(row.portfolioApprovedAt.getTime()) ||
    !row.portfolioApprovedBy ||
    !Array.isArray(row.portfolioLinks)
  )
    return [];
  const samples = portfolio.samples(row.portfolioLinks);
  return samples.length === row.portfolioLinks.length
    ? [...new Set(samples.map((sample) => sample.url))]
    : [];
}
