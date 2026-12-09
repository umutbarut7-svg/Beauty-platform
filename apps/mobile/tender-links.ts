// Single platform-independent financial contract.
import { tenderLinks } from "@beauty-platform/types";
export const {
  parseLink,
  parseTenderPage,
  readTenderLinks,
  createTenderLink,
  revokeTenderLink,
} = tenderLinks;
export type Scope = tenderLinks.Scope;
export type LinkInput = tenderLinks.LinkInput;
export type TenderLink = tenderLinks.TenderLink;
export type TenderItem = tenderLinks.TenderItem;
