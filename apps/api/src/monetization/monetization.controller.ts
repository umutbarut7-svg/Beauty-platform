/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Post,
  Query,
} from "@nestjs/common";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import {
  ForecastDto,
  ExternalTenderComparisonDto,
  TenderCorrectionDto,
  AppointmentCollectionDto,
  AppointmentTicketDto,
  RetailTicketDto,
  TicketLineReturnDto,
  OpenCashShiftDto,
  CloseCashShiftDto,
  CashDrawerMovementDto,
  RefundDto,
  SubscriptionTransitionDto,
  UsageIngestionDto,
} from "./monetization.dto.js";
import { MonetizationService } from "./monetization.service.js";
@Controller("businesses/:businessId/financial")
export class MonetizationController {
  constructor(private readonly service: MonetizationService) {}
  @Get("plans") plans(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    return this.service.plans(user, businessId);
  }
  @Get("subscription") subscription(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    return this.service.subscription(user, businessId);
  }
  @Post("subscriptions/:subscriptionId/transition") transition(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("subscriptionId", ResourceIdPipe) subscriptionId: string,
    @Body() dto: SubscriptionTransitionDto,
  ) {
    return this.service.transitionSubscription(
      user,
      businessId,
      subscriptionId,
      dto.status,
      dto.reason,
    );
  }
  @Post("usage") usage(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() dto: UsageIngestionDto,
  ) {
    return this.service.ingestUsage(user, businessId, {
      ...dto,
      quantity: BigInt(dto.quantity),
      occurredAt: new Date(dto.occurredAt),
    });
  }
  @Post("refunds") async refund(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() dto: RefundDto,
  ) {
    const record = await this.service.refund(user, businessId, {
      ...dto,
      amountMinor: BigInt(dto.amountMinor),
    });
    return { ...record, amountMinor: record.amountMinor.toString() };
  }
  @Get("summary") summary(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    return this.service.summary(user, businessId);
  }
  @Get("revenue-summary") revenueSummary(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    return this.service.revenueSummary(user, businessId);
  }
  // Read-only preview. No assertion of verified bank evidence or settlement.
  @Post("external-tender-comparison") externalTenderComparison(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() dto: ExternalTenderComparisonDto,
  ) {
    return this.service.externalTenderComparison(user, businessId, dto);
  }
  @Post("collections/:entryId/corrections")
  correctTender(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("entryId", ResourceIdPipe) entryId: string,
    @Body() dto: TenderCorrectionDto,
  ) {
    return this.service.correctTender(user, businessId, entryId, dto);
  }
  @Get("collections/:entryId/corrections")
  @Header("Cache-Control", "private, no-store")
  tenderHistory(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("entryId", ResourceIdPipe) entryId: string,
    @Query("before") before?: string,
  ) {
    return this.service.tenderHistory(user, businessId, entryId, before);
  }
  @Get("cash-shift") cashShift(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    return this.service.cashShift(user, businessId);
  }
  @Post("cash-shift") openCashShift(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() dto: OpenCashShiftDto,
  ) {
    return this.service.openCashShift(
      user,
      businessId,
      dto.amountMinor,
      dto.currency,
      dto.requestId,
    );
  }
  @Post("cash-shift/:shiftId/close") closeCashShift(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("shiftId", ResourceIdPipe) shiftId: string,
    @Body() dto: CloseCashShiftDto,
  ) {
    return this.service.closeCashShift(
      user,
      businessId,
      shiftId,
      dto.countedMinor,
      dto.varianceReason,
    );
  }
  @Get("cash-shift/:shiftId/movements") cashShiftMovements(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("shiftId", ResourceIdPipe) shiftId: string,
    @Query("after") after?: string,
  ) {
    return this.service.cashShiftMovements(user, businessId, shiftId, after);
  }

  @Post("cash-shift/:shiftId/movements") moveCashDrawer(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("shiftId", ResourceIdPipe) shiftId: string,
    @Body() dto: CashDrawerMovementDto,
  ) {
    return this.service.moveCashDrawer(user, businessId, shiftId, dto);
  }

  @Get("daily-close")
  @Header("Cache-Control", "no-store")
  dailyClose(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query("day") day?: string,
  ) {
    return this.service.dailyClose(user, businessId, day);
  }
  @Get("appointments/:appointmentId/collection") appointmentCollection(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
  ) {
    return this.service.appointmentCollection(user, businessId, appointmentId);
  }
  @Post("appointments/:appointmentId/collection") collectAppointment(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
    @Body() dto: AppointmentCollectionDto,
  ) {
    return this.service.collectAppointment(
      user,
      businessId,
      appointmentId,
      dto.method,
      dto.amountMinor,
      dto.requestId,
    );
  }
  @Get("appointments/:appointmentId/ticket") appointmentTicket(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
  ) {
    return this.service.appointmentTicket(user, businessId, appointmentId);
  }

  @Post("appointments/:appointmentId/ticket") createAppointmentTicket(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
    @Body() dto: AppointmentTicketDto,
  ) {
    return this.service.createAppointmentTicket(
      user,
      businessId,
      appointmentId,
      dto?.products,
      ...((dto?.discountPercent ? [undefined, dto.discountPercent] : []) as [
        undefined?,
        number?,
      ]),
    );
  }
  @Get("retail-tickets") retailTickets(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query("after") after?: string,
  ) {
    return this.service.retailTickets(user, businessId, after);
  }

  @Post("retail-tickets") createRetailTicket(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() dto: RetailTicketDto,
  ) {
    return this.service.createRetailTicket(user, businessId, dto);
  }

  @Get("retail-tickets/:ticketId") retailTicket(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("ticketId", ResourceIdPipe) ticketId: string,
  ) {
    return this.service.retailTicket(user, businessId, ticketId);
  }

  @Get("retail-tickets/:ticketId/collection") retailCollection(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("ticketId", ResourceIdPipe) ticketId: string,
  ) {
    return this.service.appointmentCollection(user, businessId, ticketId, true);
  }

  @Post("retail-tickets/:ticketId/collection") collectRetail(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("ticketId", ResourceIdPipe) ticketId: string,
    @Body() dto: AppointmentCollectionDto,
  ) {
    return this.service.collectAppointment(
      user,
      businessId,
      ticketId,
      dto.method,
      dto.amountMinor,
      dto.requestId,
      true,
    );
  }
  @Get("tickets/:ticketId/refund-evidence") refundEvidence(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("ticketId", ResourceIdPipe) ticketId: string,
  ) {
    return this.service.ticketRefundEvidence(user, businessId, ticketId);
  }

  @Post("tickets/:ticketId/lines/:position/returns") returnTicketLine(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("ticketId", ResourceIdPipe) ticketId: string,
    @Param("position") position: string,
    @Body() dto: TicketLineReturnDto,
  ) {
    return this.service.returnTicketLine(
      user,
      businessId,
      ticketId,
      Number(position),
      dto,
    );
  }

  @Get("refund-reconciliation")
  @Header("Cache-Control", "no-store")
  refundReconciliation(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query("days") days?: string,
  ) {
    return this.service.refundReconciliation(
      user,
      businessId,
      days === undefined ? 30 : Number(days),
    );
  }
  @Get("staff-payment-integrity")
  @Header("Cache-Control", "no-store")
  staffPaymentIntegrity(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query("days") days?: string,
  ) {
    return this.service.staffPaymentIntegrity(
      user,
      businessId,
      days === undefined ? 30 : Number(days),
    );
  }
  @Get("settlements") settlements(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    return this.service.settlements(user, businessId);
  }
  @Get("credits") credits(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    return this.service.credits(user, businessId);
  }
  @Get("accounting-export")
  @Header("Cache-Control", "no-store")
  accountingExport(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query("from") from: string,
    @Query("through") through: string,
  ) {
    return this.service.accountingExport(user, businessId, from, through);
  }

  @Get("ledger-forecast") ledgerForecast(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query("horizonDays") horizonDays?: string,
  ) {
    return this.service.ledgerForecast(
      user,
      businessId,
      horizonDays === undefined ? 30 : Number(horizonDays),
    );
  }
  @Post("forecast") forecast(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() dto: ForecastDto,
  ) {
    return this.service.forecast(
      user,
      businessId,
      (dto.periods ?? []).map((x) => ({
        ...x,
        amountMinor: BigInt(x.amountMinor),
      })),
      Number(dto.horizonDays),
    );
  }
}
