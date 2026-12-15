import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { CommunicationOutboxService } from "./communication-outbox.service.js";
import {
  ConversationsController,
  MessageReportsController,
  PushDevicesController,
} from "./communication.controller.js";
import { MessagingService } from "./messaging.service.js";
import { PushDevicesService } from "./push-devices.service.js";
import {
  CustomerNotificationsController,
  NotificationPreferencesController,
  NotificationProviderConfigsController,
  NotificationsController,
  NotificationTemplatesController,
} from "./notifications.controller.js";
import { TRANSACTIONAL_DELIVERY_TRANSPORT } from "./provider.js";
import { createTransactionalPilotTransport } from "./transactional-pilot-transport.js";
import { NotificationsService } from "./notifications.service.js";
import { TemplateRendererService } from "./template-renderer.service.js";
@Module({
  imports: [AuthModule],
  controllers: [
    CustomerNotificationsController,
    NotificationTemplatesController,
    NotificationsController,
    NotificationPreferencesController,
    NotificationProviderConfigsController,
    PushDevicesController,
    ConversationsController,
    MessageReportsController,
  ],
  providers: [
    NotificationsService,
    {
      provide: TRANSACTIONAL_DELIVERY_TRANSPORT,
      inject: [PushDevicesService],
      useFactory: (devices: PushDevicesService) =>
        createTransactionalPilotTransport(
          process.env,
          globalThis.fetch,
          devices,
        ),
    },
    CommunicationOutboxService,
    TemplateRendererService,
    PushDevicesService,
    MessagingService,
  ],
  exports: [NotificationsService, CommunicationOutboxService],
})
export class NotificationsModule {}
