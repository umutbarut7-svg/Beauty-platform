/* eslint-disable @typescript-eslint/consistent-type-imports */
import { Body, Controller, Get, Header, Param, Post } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import {
  AgentActionDto,
  AgentMessageDto,
  CreateAgentSessionDto,
} from "./agent.dto.js";
import { AgentOrchestrator } from "./agent-orchestrator.service.js";
@Controller("businesses/:businessId/ai/sessions")
@Throttle({ default: { limit: 20, ttl: 60_000 } })
export class AgentController {
  constructor(private readonly agent: AgentOrchestrator) {}
  @Post()
  @Header("Cache-Control", "no-store")
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() dto: CreateAgentSessionDto,
  ) {
    return this.agent.create({ user, businessId }, dto);
  }
  @Get(":sessionId")
  @Header("Cache-Control", "no-store")
  get(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("sessionId", ResourceIdPipe) sessionId: string,
  ) {
    return this.agent.get({ user, businessId }, sessionId);
  }
  @Post(":sessionId/messages")
  @Header("Cache-Control", "no-store")
  message(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("sessionId", ResourceIdPipe) sessionId: string,
    @Body() dto: AgentMessageDto,
  ) {
    return this.agent.message({ user, businessId }, sessionId, dto);
  }
  @Post(":sessionId/confirm")
  @Header("Cache-Control", "no-store")
  confirm(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("sessionId", ResourceIdPipe) sessionId: string,
    @Body() dto: AgentActionDto,
  ) {
    return this.agent.confirm({ user, businessId }, sessionId, dto.actionId);
  }
  @Post(":sessionId/reject")
  @Header("Cache-Control", "no-store")
  reject(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("sessionId", ResourceIdPipe) sessionId: string,
    @Body() dto: AgentActionDto,
  ) {
    return this.agent.reject({ user, businessId }, sessionId, dto.actionId);
  }
}
