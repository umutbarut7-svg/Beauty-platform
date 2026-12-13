import {
  GoogleAdsValidationController,
  GoogleAdsValidationService,
} from "./google-ads-validation.js";
import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { ConnectorsModule } from "../connectors/connectors.module.js";
import { DiscoveryModule } from "../discovery/discovery.module.js";
import { GrowthModule } from "../growth/growth.module.js";
import { GooglePlacesController } from "./google-places.controller.js";
import { GooglePlacesService } from "./google-places.service.js";
import { GoogleAnalyticsController } from "./google-analytics.controller.js";
import { GoogleAnalyticsService } from "./google-analytics.service.js";
import { GoogleCalendarController } from "./google-calendar.controller.js";
import { GoogleCalendarService } from "./google-calendar.service.js";
import { GoogleAdsController } from "./google-ads.controller.js";
import { GoogleAdsService } from "./google-ads.service.js";
import { GoogleBusinessController } from "./google-business.controller.js";
import { GoogleBusinessOperations } from "./google-business.service.js";
import { MetaAdsController } from "./meta-ads.controller.js";
import { MetaAdsService } from "./meta-ads.service.js";
import { MetaBusinessController } from "./meta-business.controller.js";
import { MetaBusinessOperations } from "./meta-business.service.js";
import { TikTokInboxController } from "./tiktok-inbox.controller.js";
import { TikTokInboxService } from "./tiktok-inbox.service.js";
import { TikTokController } from "./tiktok.controller.js";
import { TikTokService } from "./tiktok.service.js";
import {
  WhatsAppBusinessController,
  WhatsAppWebhookController,
} from "./whatsapp-business.controller.js";
import { WhatsAppBusinessService } from "./whatsapp-business.service.js";
import { YouTubePublishController } from "./youtube-publish.controller.js";
import { YouTubePublishService } from "./youtube-publish.service.js";
import { YouTubeController } from "./youtube.controller.js";
import { YouTubeService } from "./youtube.service.js";

@Module({
  imports: [AuthModule, ConnectorsModule, DiscoveryModule, GrowthModule],
  controllers: [
    GoogleBusinessController,
    GoogleAdsController,
    GoogleAdsValidationController,
    GoogleCalendarController,
    GoogleAnalyticsController,
    GooglePlacesController,
    MetaBusinessController,
    MetaAdsController,
    YouTubeController,
    YouTubePublishController,
    TikTokController,
    TikTokInboxController,
    WhatsAppBusinessController,
    WhatsAppWebhookController,
  ],
  providers: [
    GoogleBusinessOperations,
    GoogleAdsService,
    GoogleAdsValidationService,
    GoogleCalendarService,
    GoogleAnalyticsService,
    GooglePlacesService,
    MetaBusinessOperations,
    MetaAdsService,
    YouTubeService,
    YouTubePublishService,
    TikTokService,
    TikTokInboxService,
    WhatsAppBusinessService,
  ],
})
export class ConnectorOperationsModule {}
