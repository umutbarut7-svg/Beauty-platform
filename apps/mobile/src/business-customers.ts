import { businessCustomers } from "@beauty-platform/types";
export const {
  hasCustomerActivity,
  listBusinessCustomers,
  readBusinessCustomer,
  businessBookingEmail,
  readCustomerActivity,
  readCustomerAppointment,
  customerPaymentAmount,
  readAppointmentCustomers,
  readCustomerNotes,
} = businessCustomers;
export type BusinessCustomer = businessCustomers.BusinessCustomer;
export type CustomerDetail = businessCustomers.CustomerDetail;
export type BusinessBooking = businessCustomers.BusinessBooking;
export type CustomerActivitySection = businessCustomers.CustomerActivitySection;
export type CustomerAppointment = businessCustomers.CustomerAppointment;
export type CustomerRetailActivity = businessCustomers.CustomerRetailActivity;
export type CustomerActivityItem = businessCustomers.CustomerActivityItem;
