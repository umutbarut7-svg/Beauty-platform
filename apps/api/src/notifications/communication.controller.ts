/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  Body,
  Controller,
  Delete,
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
  CreateConversationDto,
  MessageListQueryDto,
  SendMessageDto,
  ReportMessageDto,
  ReadVisibleMessagesDto,
  ReviewMessageReportDto,
} from "./messaging.dto.js";
import { MessagingService } from "./messaging.service.js";
import { RegisterPushDeviceDto } from "./notification.dto.js";
import { PushDevicesService } from "./push-devices.service.js";
@Controller("businesses/:businessId/push-devices")
export class PushDevicesController {
  constructor(private readonly s: PushDevicesService) {}
  @Get() list(
    @CurrentUser() u: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
  ) {
    return this.s.list(u, b);
  }
  @Post() async register(
    @CurrentUser() u: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
    @Body() d: RegisterPushDeviceDto,
  ) {
    const { id, platform, isActive } = await this.s.register(u, b, d);
    return { id, platform, isActive };
  }
  @Delete(":id") async revoke(
    @CurrentUser() u: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
    @Param("id", ResourceIdPipe) id: string,
  ) {
    const device = await this.s.revoke(u, b, id);
    return {
      id: device.id,
      platform: device.platform,
      isActive: device.isActive,
      invalidatedAt: device.invalidatedAt,
    };
  }
}
@Controller("businesses/:businessId/conversations")
export class ConversationsController {
  constructor(private readonly s: MessagingService) {}
  @Post() create(
    @CurrentUser() u: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
    @Body() d: CreateConversationDto,
  ) {
    return this.s.create(u, b, d);
  }
  @Post("appointments/:appointmentId")
  @Header("Cache-Control", "no-store")
  openAppointment(
    @CurrentUser() u: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
  ) {
    return this.s.openAppointment(u, b, appointmentId);
  }
  @Get() list(
    @CurrentUser() u: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
  ) {
    return this.s.list(u, b);
  }
  @Get(":id") detail(
    @CurrentUser() u: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
    @Param("id", ResourceIdPipe) id: string,
  ) {
    return this.s.detail(u, b, id);
  }
  @Get(":id/messages")
  @Header("Cache-Control", "no-store")
  messages(
    @CurrentUser() u: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
    @Param("id", ResourceIdPipe) id: string,
    @Query() q: MessageListQueryDto,
  ) {
    return this.s.messages(u, b, id, q);
  }
  @Post(":id/messages") send(
    @CurrentUser() u: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
    @Param("id", ResourceIdPipe) id: string,
    @Body() d: SendMessageDto,
  ) {
    return this.s.send(u, b, id, d);
  }
  @Post(":id/messages/read-visible")
  @Header("Cache-Control", "no-store")
  readVisible(
    @CurrentUser() u: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
    @Param("id", ResourceIdPipe) id: string,
    @Body() dto: ReadVisibleMessagesDto,
  ) {
    return this.s.markVisibleRead(u, b, id, dto.messageIds);
  }
  @Post(":id/messages/:messageId/read") read(
    @CurrentUser() u: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
    @Param("id", ResourceIdPipe) id: string,
    @Param("messageId", ResourceIdPipe) m: string,
  ) {
    return this.s.markRead(u, b, id, m);
  }
  @Post(":id/participants/:userId/block")
  blockPeer(
    @CurrentUser() u: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
    @Param("id", ResourceIdPipe) id: string,
    @Param("userId", ResourceIdPipe) peerId: string,
  ) {
    return this.s.blockPeer(u, b, id, peerId);
  }

  @Post(":id/messages/:messageId/report")
  report(
    @CurrentUser() u: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
    @Param("id", ResourceIdPipe) id: string,
    @Param("messageId", ResourceIdPipe) messageId: string,
    @Body() dto: ReportMessageDto,
  ) {
    return this.s.report(u, b, id, messageId, dto);
  }
}

@Controller("businesses/:businessId/message-reports")
export class MessageReportsController {
  constructor(private readonly s: MessagingService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(
    @CurrentUser() u: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
    @Query() q: MessageListQueryDto,
  ) {
    return this.s.listReports(u, b, q);
  }

  @Post(":reportId/review")
  @Header("Cache-Control", "no-store")
  review(
    @CurrentUser() u: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
    @Param("reportId", ResourceIdPipe) reportId: string,
    @Body() dto: ReviewMessageReportDto,
  ) {
    return this.s.reviewReport(u, b, reportId, dto);
  }
}
