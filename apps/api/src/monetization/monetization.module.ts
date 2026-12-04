import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { GlobalizationModule } from "../globalization/globalization.module.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { MonetizationController } from "./monetization.controller.js";
import { MonetizationEngine } from "./monetization-engine.service.js";
import { MonetizationService } from "./monetization.service.js";
import { StaffPerformanceController } from "./staff-performance.controller.js";
import { StaffPerformanceService } from "./staff-performance.service.js";
@Module({
  imports: [AuthModule, GlobalizationModule],
  controllers: [MonetizationController, StaffPerformanceController],
  providers: [
    MonetizationEngine,
    MonetizationService,
    StaffPerformanceService,
    ResourceIdPipe,
  ],
  exports: [MonetizationEngine, MonetizationService],
})
export class MonetizationModule {}
