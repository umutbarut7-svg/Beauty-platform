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
import {
  GoogleCalendarEventsController,
  GoogleCalendarEventsService,
} from "./google-calendar-events.js";
import { GoogleCalendarController } from "./google-calendar.controller.js";
import { GoogleCalendarService } from "./google-calendar.service.js";
import { GoogleAdsController } from "./google-ads.controller.js";
import { GoogleAdsService } from "./google-ads.service.js";
import { GoogleBusinessController } from "./google-business.controller.js";
import { GoogleBusinessOperations } from "./google-business.service.js";
import {
  MetaAdsDraftController,
  MetaAdsDraftService,
} from "./meta-ads-draft.js";
import { MetaAdsController } from "./meta-ads.controller.js";
import { MetaAdsService } from "./meta-ads.service.js";
import { MetaBusinessController } from "./meta-business.controller.js";
import { MetaBusinessOperations } from "./meta-business.service.js";
import { TikTokDirectController } from "./tiktok-direct.controller.js";
import { TikTokDirectService } from "./tiktok-direct.service.js";
import { TikTokInboxController } from "./tiktok-inbox.controller.js";
import { TikTokInboxService } from "./tiktok-inbox.service.js";
import { TikTokController } from "./tiktok.controller.js";
import { TikTokService } from "./tiktok.service.js";
import {
  WhatsAppBusinessController,
  WhatsAppCustomerConsentController,
  WhatsAppInboxController,
  WhatsAppWebhookController,
} from "./whatsapp-business.controller.js";
import { WhatsAppInboxService } from "./whatsapp-inbox.service.js";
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
    GoogleCalendarEventsController,
    GoogleAnalyticsController,
    GooglePlacesController,
    MetaBusinessController,
    MetaAdsController,
    MetaAdsDraftController,
    YouTubeController,
    YouTubePublishController,
    TikTokController,
    TikTokInboxController,
    TikTokDirectController,
    WhatsAppBusinessController,
    WhatsAppWebhookController,
    WhatsAppCustomerConsentController,
    WhatsAppInboxController,
  ],
  providers: [
    GoogleBusinessOperations,
    GoogleAdsService,
    GoogleAdsValidationService,
    GoogleCalendarService,
    GoogleCalendarEventsService,
    GoogleAnalyticsService,
    GooglePlacesService,
    MetaBusinessOperations,
    MetaAdsService,
    MetaAdsDraftService,
    YouTubeService,
    YouTubePublishService,
    TikTokService,
    TikTokInboxService,
    TikTokDirectService,
    WhatsAppBusinessService,
    WhatsAppInboxService,
  ],
})
export class ConnectorOperationsModule {}
