/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Param,
  Query,
  Post,
  Req,
  ServiceUnavailableException,
} from "@nestjs/common";
import type { MultipartFile } from "@fastify/multipart";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { VisualService } from "./visual.service.js";
import { SemanticService } from "./semantic.service.js";
import { VisualMatchesService } from "./visual-matches.service.js";
import { VerificationService } from "./verification.service.js";
import {
  IndexCatalogDto,
  PhotoConsentDto,
  TargetPhotoConsentDto,
  DesiredLookDraftDto,
  DesiredLookCompareDto,
  RefreshVisualMatchesDto,
  SemanticQueryDto,
  VerificationDecisionDto,
  VerificationSubmitDto,
  VisualAnswersDto,
  VisualSessionDto,
} from "./visual.dto.js";
import { MAX_PHOTO_BYTES } from "./providers/private-photo-store.js";
import { Equals, IsIn } from "class-validator";
class PassportPhotoConsent {
  @IsIn(["BEFORE", "AFTER"]) side!: "BEFORE" | "AFTER";
  @Equals(true) accepted!: boolean;
}
@Controller("mvp/v1")
export class VisualController {
  constructor(
    private readonly visual: VisualService,
    private readonly semantic: SemanticService,
    private readonly verification: VerificationService,
    private readonly visualMatches: VisualMatchesService,
  ) {}
  @Get("passport/:resultId/photos")
  @Header("Cache-Control", "private, no-store")
  passportPhotos(
    @CurrentUser() user: AuthenticatedUser,
    @Param("resultId", ResourceIdPipe) resultId: string,
  ) {
    return this.visual.passportPhotos(user, resultId);
  }
  @Get("passport/:resultId/photos/:photoId")
  @Header("Cache-Control", "private, no-store")
  passportPreview(
    @CurrentUser() user: AuthenticatedUser,
    @Param("resultId", ResourceIdPipe) resultId: string,
    @Param("photoId", ResourceIdPipe) photoId: string,
  ) {
    return this.visual.passportPreview(user, resultId, photoId);
  }
  @Post("passport/:resultId/photos/:photoId/link")
  @Header("Cache-Control", "private, no-store")
  linkPhoto(
    @CurrentUser() user: AuthenticatedUser,
    @Param("resultId", ResourceIdPipe) resultId: string,
    @Param("photoId", ResourceIdPipe) photoId: string,
    @Body() input: PassportPhotoConsent,
  ) {
    return this.visual.linkPassportPhoto(user, resultId, photoId, input.side);
  }
  @Post("passport/:resultId/photos/:photoId/unlink")
  @Header("Cache-Control", "private, no-store")
  unlinkPhoto(
    @CurrentUser() user: AuthenticatedUser,
    @Param("resultId", ResourceIdPipe) resultId: string,
    @Param("photoId", ResourceIdPipe) photoId: string,
  ) {
    return this.visual.linkPassportPhoto(user, resultId, photoId, null);
  }
  @Get("photos/policy") @Header("Cache-Control", "private, no-store") policy(
    @Query("area") area?: string,
  ) {
    return this.visual.capability(area);
  }
  @Get("photos/policies")
  @Header("Cache-Control", "private, no-store")
  policies() {
    return this.visual.capabilities();
  }
  @Post("photos/consents") consent(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: PhotoConsentDto,
  ) {
    return this.visual.consent(user, dto);
  }
  @Get("photos/consents")
  @Header("Cache-Control", "private, no-store")
  consents(
    @CurrentUser() user: AuthenticatedUser,
    @Query("area") area?: string,
  ) {
    return this.visual.consents(user, area);
  }
  @Get("photos/consents/page")
  @Header("Cache-Control", "private, no-store")
  consentsPage(
    @CurrentUser() user: AuthenticatedUser,
    @Query("area") area?: string,
    @Query("after") after?: string,
  ) {
    return this.visual.consentsPage(user, area, after);
  }
  @Get("photos/consents/current")
  @Header("Cache-Control", "private, no-store")
  currentConsent(
    @CurrentUser() user: AuthenticatedUser,
    @Query("area") area?: string,
  ) {
    return this.visual.currentConsent(user, area);
  }
  @Post("photos/:photoId/discard-unused")
  @Header("Cache-Control", "private, no-store")
  discardUnused(
    @CurrentUser() user: AuthenticatedUser,
    @Param("photoId", ResourceIdPipe) id: string,
  ) {
    return this.visual.discardUnusedPhoto(user, id);
  }
  @Post("photos/consents/:consentId/withdraw") withdraw(
    @CurrentUser() user: AuthenticatedUser,
    @Param("consentId", ResourceIdPipe) id: string,
  ) {
    return this.visual.withdraw(user, id);
  }
  @Get("visual/targets/policy")
  @Header("Cache-Control", "private, no-store")
  targetPolicy(@Query("area") area?: string) {
    return this.visual.targetCapability(area);
  }
  @Post("visual/targets/consents")
  targetConsent(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: TargetPhotoConsentDto,
  ) {
    return this.visual.targetConsent(user, dto);
  }
  @Post("visual/targets/upload/:consentId")
  async uploadTarget(
    @CurrentUser() user: AuthenticatedUser,
    @Param("consentId", ResourceIdPipe) id: string,
    @Req() req: { file(options: unknown): Promise<MultipartFile | undefined> },
    @Query("area") area?: string,
  ) {
    if (!this.visual.targetCapability(area).available)
      throw new ServiceUnavailableException("DESIRED_LOOK_UNAVAILABLE");
    await this.visual.assertUploadConsent(user, id, area, "DESIRED_LOOK");
    const { bytes, mime } = await this.readPhoto(req);
    return this.visual.upload(user, id, bytes, mime, area, "DESIRED_LOOK");
  }
  @Get("visual/sessions/:sessionId/target")
  @Header("Cache-Control", "private, no-store")
  readDesiredLook(
    @CurrentUser() user: AuthenticatedUser,
    @Param("sessionId", ResourceIdPipe) sessionId: string,
    @Query("area") area?: string,
  ) {
    return this.visual.desiredLookDraft(user, sessionId, area);
  }
  @Post("visual/sessions/:sessionId/target")
  @Header("Cache-Control", "private, no-store")
  linkDesiredLook(
    @CurrentUser() user: AuthenticatedUser,
    @Param("sessionId", ResourceIdPipe) sessionId: string,
    @Body() dto: DesiredLookDraftDto,
  ) {
    return this.visual.linkDesiredLook(user, sessionId, dto);
  }
  @Get("visual/targets/comparison-policy")
  @Header("Cache-Control", "private, no-store")
  comparisonPolicy(@Query("area") area?: string) {
    return this.visual.comparisonCapability(area);
  }
  @Get("visual/sessions/:sessionId/target/comparison")
  @Header("Cache-Control", "private, no-store")
  desiredLookComparison(
    @CurrentUser() user: AuthenticatedUser,
    @Param("sessionId", ResourceIdPipe) sessionId: string,
    @Query("area") area?: string,
  ) {
    return this.visual.desiredLookComparison(user, sessionId, area);
  }
  @Post("visual/sessions/:sessionId/target/comparison")
  @Header("Cache-Control", "private, no-store")
  compareDesiredLook(
    @CurrentUser() user: AuthenticatedUser,
    @Param("sessionId", ResourceIdPipe) sessionId: string,
    @Body() dto: DesiredLookCompareDto,
  ) {
    return this.visual.compareDesiredLook(user, sessionId, dto);
  }
  @Post("visual/sessions/:sessionId/target/comparison/withdraw")
  @Header("Cache-Control", "private, no-store")
  withdrawDesiredLookComparison(
    @CurrentUser() user: AuthenticatedUser,
    @Param("sessionId", ResourceIdPipe) sessionId: string,
    @Body() dto: DesiredLookDraftDto,
  ) {
    return this.visual.withdrawDesiredLookComparison(user, sessionId, dto);
  }
  @Get("visual/sessions/:sessionId/target/:photoId/preview")
  @Header("Cache-Control", "private, no-store")
  targetPreview(
    @CurrentUser() user: AuthenticatedUser,
    @Param("sessionId", ResourceIdPipe) id: string,
    @Param("photoId", ResourceIdPipe) photoId: string,
    @Query("area") area?: string,
  ) {
    return this.visual.targetPreview(user, id, photoId, area);
  }
  @Post("photos/upload/:consentId") async upload(
    @CurrentUser() user: AuthenticatedUser,
    @Param("consentId", ResourceIdPipe) id: string,
    @Req() req: { file(options: unknown): Promise<MultipartFile | undefined> },
    @Query("area") area?: string,
  ) {
    if (!this.visual.capability(area).available)
      throw new ServiceUnavailableException("VISUAL_WORKFLOW_UNAVAILABLE");
    await this.visual.assertUploadConsent(user, id, area);
    const { bytes, mime } = await this.readPhoto(req);
    return this.visual.upload(user, id, bytes, mime, area);
  }
  private async readPhoto(req: {
    file(options: unknown): Promise<MultipartFile | undefined>;
  }) {
    let file: MultipartFile | undefined;
    let bytes: Buffer;
    try {
      file = await req.file({
        limits: { files: 1, fields: 0, parts: 1, fileSize: MAX_PHOTO_BYTES },
      });
      if (
        !file ||
        file.fieldname !== "photo" ||
        !["image/jpeg", "image/png"].includes(file.mimetype)
      )
        throw new Error("InvalidPhotoUpload");
      bytes = await file.toBuffer();
      if (file.file.truncated) throw new Error("PhotoSizeLimit");
    } catch {
      throw new BadRequestException("PHOTO_UPLOAD_INVALID");
    }
    return { bytes, mime: file.mimetype };
  }
  @Post("visual/sessions") create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: VisualSessionDto,
  ) {
    return this.visual.create(user, dto);
  }
  @Get("visual/comparison")
  @Header("Cache-Control", "private, no-store")
  comparison(
    @CurrentUser() user: AuthenticatedUser,
    @Query("area") area?: string,
  ) {
    return this.visual.comparison(user, area);
  }
  @Get("visual/sessions")
  @Header("Cache-Control", "no-store")
  list(@CurrentUser() user: AuthenticatedUser, @Query("area") area?: string) {
    return this.visual.list(user, area);
  }
  @Get("visual/sessions/:sessionId/preview")
  @Header("Cache-Control", "private, no-store")
  reportPreview(
    @CurrentUser() user: AuthenticatedUser,
    @Param("sessionId", ResourceIdPipe) id: string,
    @Query("area") area?: string,
  ) {
    return this.visual.reportPreview(user, id, area);
  }
  @Get("visual/sessions/:sessionId")
  @Header("Cache-Control", "no-store")
  get(
    @CurrentUser() user: AuthenticatedUser,
    @Param("sessionId", ResourceIdPipe) id: string,
    @Query("area") area?: string,
  ) {
    return this.visual.get(user, id, undefined, area);
  }
  @Post("visual/sessions/:sessionId/analyze") analyze(
    @CurrentUser() user: AuthenticatedUser,
    @Param("sessionId", ResourceIdPipe) id: string,
    @Body() dto: VisualAnswersDto,
  ) {
    return this.visual.analyze(
      user,
      id,
      dto.answers,
      dto.expectedAttempt,
      dto.area,
    );
  }
  @Get("visual/sessions/:sessionId/target/:photoId/experts")
  @Header("Cache-Control", "private, no-store")
  targetExpertOptions(
    @CurrentUser() user: AuthenticatedUser,
    @Param("sessionId", ResourceIdPipe) id: string,
    @Param("photoId", ResourceIdPipe) photoId: string,
    @Query("area") area?: string,
    @Query("attempt") attempt?: string,
    @Query("service") service?: string,
  ) {
    return this.visualMatches.targetExperts(
      user,
      id,
      photoId,
      area,
      attempt,
      service,
    );
  }
  @Get("visual/sessions/:sessionId/experts")
  @Header("Cache-Control", "private, no-store")
  expertOptions(
    @CurrentUser() user: AuthenticatedUser,
    @Param("sessionId", ResourceIdPipe) id: string,
    @Query("area") area?: string,
  ) {
    return this.visualMatches.experts(user, id, area);
  }
  @Get("visual/sessions/:sessionId/matches")
  @Header("Cache-Control", "no-store")
  savedMatches(
    @CurrentUser() user: AuthenticatedUser,
    @Param("sessionId", ResourceIdPipe) id: string,
  ) {
    return this.visualMatches.get(user, id);
  }
  @Post("visual/sessions/:sessionId/matches")
  @Header("Cache-Control", "no-store")
  matches(
    @CurrentUser() user: AuthenticatedUser,
    @Param("sessionId", ResourceIdPipe) id: string,
  ) {
    return this.visualMatches.create(user, id);
  }
  @Post("visual/sessions/:sessionId/matches/refresh")
  @Header("Cache-Control", "no-store")
  refreshMatches(
    @CurrentUser() user: AuthenticatedUser,
    @Param("sessionId", ResourceIdPipe) id: string,
    @Body() dto: RefreshVisualMatchesDto,
  ) {
    return this.visualMatches.refresh(user, id, dto);
  }
  @Post("businesses/:businessId/services/:serviceId/semantic-index") index(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
    @Param("serviceId", ResourceIdPipe) s: string,
    @Body() dto: IndexCatalogDto,
  ) {
    return this.semantic.enqueue(user, b, s, dto.idempotencyKey);
  }
  @Get("businesses/:businessId/ai-match/pilot/catalog")
  @Header("Cache-Control", "no-store")
  semanticPilotCatalog(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
  ) {
    return this.semantic.pilotCatalog(user, b);
  }
  @Get("businesses/:businessId/ai-match/pilot")
  @Header("Cache-Control", "no-store")
  semanticPilot(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
  ) {
    return this.semantic.pilotCapability(user, b);
  }
  @Post("businesses/:businessId/ai-match") businessMatch(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
    @Body() dto: SemanticQueryDto,
  ) {
    return this.semantic.businessSearch(user, b, dto.query);
  }
  @Get("verification/policy") verificationPolicy() {
    return this.verification.policy();
  }
  @Get("businesses/:businessId/verification")
  @Header("Cache-Control", "no-store")
  verificationRequests(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
  ) {
    return this.verification.list(user, b);
  }
  @Post("businesses/:businessId/verification")
  @Header("Cache-Control", "no-store")
  submit(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
    @Body() dto: VerificationSubmitDto,
  ) {
    return this.verification.submit(user, b, dto.policyVersion, dto.answers);
  }
  @Post("businesses/:businessId/verification/:requestId/review")
  @Header("Cache-Control", "no-store")
  review(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
    @Param("requestId", ResourceIdPipe) id: string,
    @Body() dto: VerificationDecisionDto,
  ) {
    return this.verification.decide(user, b, id, dto.decision, dto.note);
  }
  @Post("businesses/:businessId/verification/:requestId/cancel")
  @Header("Cache-Control", "no-store")
  cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
    @Param("requestId", ResourceIdPipe) id: string,
  ) {
    return this.verification.cancel(user, b, id);
  }
}
