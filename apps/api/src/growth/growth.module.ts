import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { GlobalizationModule } from "../globalization/globalization.module.js";
import { MonetizationModule } from "../monetization/monetization.module.js";
import { CampaignReferenceService } from "./campaign-reference.service.js";
import { CampaignLinksController } from "./campaign-links.controller.js";
import {
  LaunchGrowthController,
  LaunchGrowthService,
} from "./launch-growth.js";
import { AdDraftController, AdDraftService } from "./ad-drafts.js";
import { GrowthController } from "./growth.controller.js";
import { GrowthEngine } from "./growth-engine.service.js";
import { GrowthService } from "./growth.service.js";
@Module({
  imports: [AuthModule, GlobalizationModule, MonetizationModule],
  controllers: [
    GrowthController,
    AdDraftController,
    CampaignLinksController,
    LaunchGrowthController,
  ],
  providers: [
    GrowthEngine,
    GrowthService,
    AdDraftService,
    CampaignReferenceService,
    ResourceIdPipe,
    LaunchGrowthService,
  ],
  exports: [GrowthEngine, GrowthService, CampaignReferenceService],
})
export class GrowthModule {}
