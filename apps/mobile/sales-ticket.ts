// Shared platform-independent financial contract.
import { salesTicket } from "@beauty-platform/types";
export const {
  readSaleProducts,
  selectProduct,
  validateSelections,
  parseSaleTicket,
  createSaleTicket,
  readRetailTickets,
  searchSaleCustomers,
} = salesTicket;
export type ProductQuote = salesTicket.ProductQuote;
export type ProductSelection = salesTicket.ProductSelection;
export type TicketDraft = salesTicket.TicketDraft;
export type SaleTicket = salesTicket.SaleTicket;
export type SaleCustomer = salesTicket.SaleCustomer;
