import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { GlobalizationModule } from "../globalization/globalization.module.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { AIProviderBudgetService } from "./ai-provider-budget.service.js";
import { AICostOverviewController } from "./ai-cost-overview.controller.js";
import { AICostReceiptService } from "./ai-cost-receipt.service.js";
import { CashRecoveryController } from "./cash-recovery.controller.js";
import { CashRecoveryService } from "./cash-recovery.service.js";
import { SalesRecoveryService } from "./sales-recovery.service.js";
import { SalesRecoveryController } from "./sales-recovery.controller.js";
import { RecoveryReviewController } from "./recovery-review.controller.js";
import { RecoveryReviewService } from "./recovery-review.service.js";
import { TenderLinkService } from "./tender-link.service.js";
import {
  SignedTenderController,
  SignedTenderService,
} from "./signed-tender.service.js";
import {
  TokenxTerminalController,
  TokenxTerminalService,
} from "./tokenx-terminal.js";
import { TenderLinkController } from "./tender-link.controller.js";
import {
  OperatingExpensesController,
  OperatingExpensesService,
} from "./operating-expenses.js";
import {
  InvoiceHandoffController,
  InvoiceHandoffService,
} from "./invoice-handoff.js";
import { TicketDeskController } from "./ticket-desk.js";
import { MonetizationController } from "./monetization.controller.js";
import { MonetizationEngine } from "./monetization-engine.service.js";
import { TokenxWebhookController } from "./tokenx-webhook.js";
import { MonetizationService } from "./monetization.service.js";
import { StaffPerformanceController } from "./staff-performance.controller.js";
import { StaffPerformanceService } from "./staff-performance.service.js";
import { StaffEarningsController } from "./staff-earnings.controller.js";
import { StaffEarningsService } from "./staff-earnings.service.js";
import {
  ProductOrdersController,
  ProductOrdersService,
} from "./product-orders.js";
@Module({
  imports: [AuthModule, GlobalizationModule],
  controllers: [
    ProductOrdersController,
    MonetizationController,
    TicketDeskController,
    AICostOverviewController,
    StaffPerformanceController,
    StaffEarningsController,
    CashRecoveryController,
    SalesRecoveryController,
    RecoveryReviewController,
    TenderLinkController,
    TokenxTerminalController,
    TokenxWebhookController,
    SignedTenderController,
    OperatingExpensesController,
    InvoiceHandoffController,
  ],
  providers: [
    ProductOrdersService,
    MonetizationEngine,
    MonetizationService,
    AICostReceiptService,
    AIProviderBudgetService,
    StaffPerformanceService,
    StaffEarningsService,
    CashRecoveryService,
    SalesRecoveryService,
    RecoveryReviewService,
    TenderLinkService,
    TokenxTerminalService,
    SignedTenderService,
    OperatingExpensesService,
    InvoiceHandoffService,
    ResourceIdPipe,
  ],
  exports: [
    MonetizationEngine,
    MonetizationService,
    AICostReceiptService,
    AIProviderBudgetService,
  ],
})
export class MonetizationModule {}
