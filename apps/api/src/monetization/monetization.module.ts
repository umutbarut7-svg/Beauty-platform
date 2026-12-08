import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { GlobalizationModule } from "../globalization/globalization.module.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { AICostReceiptService } from "./ai-cost-receipt.service.js";
import { MonetizationController } from "./monetization.controller.js";
import { MonetizationEngine } from "./monetization-engine.service.js";
import { MonetizationService } from "./monetization.service.js";
import { StaffPerformanceController } from "./staff-performance.controller.js";
import { StaffPerformanceService } from "./staff-performance.service.js";
import { StaffEarningsController } from "./staff-earnings.controller.js";
import { StaffEarningsService } from "./staff-earnings.service.js";
@Module({
  imports: [AuthModule, GlobalizationModule],
  controllers: [MonetizationController, StaffPerformanceController, StaffEarningsController],
  providers: [
    MonetizationEngine,
    MonetizationService,
    AICostReceiptService,
    StaffPerformanceService,
    StaffEarningsService,
    ResourceIdPipe,
  ],
  exports: [MonetizationEngine, MonetizationService, AICostReceiptService],
})
export class MonetizationModule {}
