import { VisualExpertReviewController } from "./visual-expert-review.controller.js";
import { VisualExpertReviewService } from "./visual-expert-review.service.js";
import { PrivateCareController } from "./private-care.controller.js";
import { Module } from "@nestjs/common";
import { MonetizationModule } from "../monetization/monetization.module.js";
import { AuthModule } from "../auth/auth.module.js";
import { AppointmentsModule } from "../appointments/appointments.module.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { MvpController } from "./mvp.controller.js";
import { MvpService } from "./mvp.service.js";
import { PassportWorker } from "./passport-worker.service.js";
import { VisualController } from "./visual.controller.js";
import { VisualService, MvpExternalGuard } from "./visual.service.js";
import { VisualMatchesService } from "./visual-matches.service.js";
import { SemanticService } from "./semantic.service.js";
import { VerificationService } from "./verification.service.js";
import { PhotoMaintenanceService } from "./photo-maintenance.service.js";
import { PrivatePhotoStore } from "./providers/private-photo-store.js";
import { OpenAiBeautyProvider } from "./providers/openai-beauty.provider.js";
import { AISafetyEngine } from "../ai/ai-safety.service.js";

@Module({
  imports: [AuthModule, AppointmentsModule, MonetizationModule],
  controllers: [
    MvpController,
    VisualController,
    PrivateCareController,
    VisualExpertReviewController,
  ],
  providers: [
    MvpService,
    VisualExpertReviewService,
    ResourceIdPipe,
    PassportWorker,
    VisualService,
    MvpExternalGuard,
    VisualMatchesService,
    SemanticService,
    VerificationService,
    PhotoMaintenanceService,
    PrivatePhotoStore,
    OpenAiBeautyProvider,
    AISafetyEngine,
  ],
})
export class MvpModule {}
