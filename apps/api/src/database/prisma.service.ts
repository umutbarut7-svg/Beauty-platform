/* eslint-disable @typescript-eslint/no-explicit-any */
import type { OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { Injectable } from "@nestjs/common";
import * as PrismaPackage from "@prisma/client";

const { PrismaClient } = PrismaPackage as unknown as {
  PrismaClient: new () => {
    $connect(): Promise<void>;
    $disconnect(): Promise<void>;
    user: any;
    accountDeletionRequest: PrismaPackage.PrismaClient["accountDeletionRequest"];
    providerConnection: PrismaPackage.PrismaClient["providerConnection"];
    connectorOAuthAttempt: PrismaPackage.PrismaClient["connectorOAuthAttempt"];
    ticketOperator: PrismaPackage.PrismaClient["ticketOperator"];
    appointmentTicket: PrismaPackage.PrismaClient["appointmentTicket"];
    productOrder: PrismaPackage.PrismaClient["productOrder"];
    ticketLineReturn: PrismaPackage.PrismaClient["ticketLineReturn"];
    staffCommissionRate: PrismaPackage.PrismaClient["staffCommissionRate"];
    cashDrawerMovement: PrismaPackage.PrismaClient["cashDrawerMovement"];
    cashShift: PrismaPackage.PrismaClient["cashShift"];
    invoiceHandoff: PrismaPackage.PrismaClient["invoiceHandoff"];
    invoiceHandoffIssuance: PrismaPackage.PrismaClient["invoiceHandoffIssuance"];
    operatingExpense: PrismaPackage.PrismaClient["operatingExpense"];
    cashRecoveryOperation: PrismaPackage.PrismaClient["cashRecoveryOperation"];
    externalTenderLink: PrismaPackage.PrismaClient["externalTenderLink"];
    supplierProfile: PrismaPackage.PrismaClient["supplierProfile"];
    b2BQuoteRequest: PrismaPackage.PrismaClient["b2BQuoteRequest"];
    catalogProduct: PrismaPackage.PrismaClient["catalogProduct"];
    inventoryOperation: PrismaPackage.PrismaClient["inventoryOperation"];
    crmCreateReceipt: PrismaPackage.PrismaClient["crmCreateReceipt"];
    inventoryMovement: PrismaPackage.PrismaClient["inventoryMovement"];
    refreshSession: any;
    businessMember: any;
    business: any;
    location: any;
    staff: any;
    service: any;
    staffLocation: any;
    staffService: any;
    staffProfileService: any;
    serviceCategory: any;
    branch: any;
    businessSettings: any;
    workingHour: any;
    staffWorkingHour: any;
    staffTimeOff: any;
    appointment: any;
    beautyJobResult: PrismaPackage.PrismaClient["beautyJobResult"];
    beautyJobSatisfaction: PrismaPackage.PrismaClient["beautyJobSatisfaction"];
    mvpPhotoConsent: PrismaPackage.PrismaClient["mvpPhotoConsent"];
    mvpPhoto: PrismaPackage.PrismaClient["mvpPhoto"];
    passportPhoto: PrismaPackage.PrismaClient["passportPhoto"];
    mvpPhotoAnalysis: PrismaPackage.PrismaClient["mvpPhotoAnalysis"];
    visualExpertShare: PrismaPackage.PrismaClient["visualExpertShare"];
    visualExpertReview: PrismaPackage.PrismaClient["visualExpertReview"];
    mvpDesiredLookDraft: PrismaPackage.PrismaClient["mvpDesiredLookDraft"];
    mvpVisualReferenceRelease: PrismaPackage.PrismaClient["mvpVisualReferenceRelease"];
    mvpPrivacyEvent: PrismaPackage.PrismaClient["mvpPrivacyEvent"];
    mvpVerificationRequest: PrismaPackage.PrismaClient["mvpVerificationRequest"];
    appointmentStatusHistory: any;
    customer: any;
    businessCustomer: any;
    whatsAppInboxConsent: PrismaPackage.PrismaClient["whatsAppInboxConsent"];
    whatsAppInboxMessage: PrismaPackage.PrismaClient["whatsAppInboxMessage"];
    customerNote: any;
    customerTag: any;
    customerTagAssignment: any;
    customerSegment: any;
    customerSegmentMembership: any;
    automation: any;
    automationEvent: any;
    automationExecution: any;
    notificationTemplate: any;
    notification: any;
    notificationDelivery: any;
    notificationPreference: any;
    notificationProviderConfig: any;
    pushDevice: any;
    conversation: any;
    conversationParticipant: any;
    message: any;
    messageReceipt: any;
    communicationBlock: PrismaPackage.PrismaClient["communicationBlock"];
    messageReport: PrismaPackage.PrismaClient["messageReport"];
    publicContentReport: PrismaPackage.PrismaClient["publicContentReport"];
    communicationOutbox: any;
    idempotencyRecord: any;
    infrastructureCacheEntry: any;
    backgroundJob: any;
    auditLog: any;
    securityEvent: any;
    abuseLimitBucket: any;
    agentSession: any;
    agentTurn: any;
    agentPendingAction: any;
    agentToolExecution: any;
    aIRun: PrismaPackage.PrismaClient["aIRun"];
    aITraceEvent: PrismaPackage.PrismaClient["aITraceEvent"];
    aIEvaluation: PrismaPackage.PrismaClient["aIEvaluation"];
    aISafetyIncident: PrismaPackage.PrismaClient["aISafetyIncident"];
    aIKillSwitch: PrismaPackage.PrismaClient["aIKillSwitch"];
    predictionStrategyVersion: any;
    prediction: any;
    predictionSignal: any;
    predictionEvidence: any;
    predictionFeedback: any;
    predictionOutcome: any;
    predictionEvent: any;
    beautyDNAProfile: any;
    beautyDNATrait: any;
    beautyDNAEvidence: any;
    beautyDNAVersion: any;
    beautyDNAEvent: any;
    professionalIntelligenceProfile: any;
    professionalSkill: any;
    professionalSkillEvidence: any;
    professionalExperience: any;
    professionalCredential: any;
    professionalCareerEvent: any;
    professionalPerformanceSignal: any;
    professionalIntelligenceVersion: any;
    businessIntelligenceProfile: any;
    businessMetricDefinition: any;
    businessMetricObservation: any;
    businessMetricSnapshot: any;
    businessInsight: any;
    businessOpportunity: any;
    businessRiskSignal: any;
    businessBenchmark: any;
    businessGrowthRecommendation: any;
    businessGrowthExperiment: any;
    businessGrowthExperimentResult: any;
    businessIntelligenceVersion: any;
    marketplaceLiquidityProfile: any;
    marketplaceDemandSignal: any;
    customerResultDemand: PrismaPackage.PrismaClient["customerResultDemand"];
    launchInterest: PrismaPackage.PrismaClient["launchInterest"];
    marketplaceSupplySignal: any;
    marketplaceCapacityObservation: any;
    marketplaceLiquiditySnapshot: any;
    marketplaceSupplyGap: any;
    marketplaceSupplyOpportunity: any;
    marketplaceNetworkSignal: any;
    marketplaceLiquidityVersion: any;
    aPIApplication: any;
    aPIClient: any;
    aPICredential: any;
    aPIGrant: any;
    webhookEndpoint: any;
    webhookDelivery: any;
    webhookAttempt: any;
    aPIUsageRecord: any;
    aPIRateLimitBucket: PrismaPackage.PrismaClient["aPIRateLimitBucket"];
    market: any;
    marketConfiguration: any;
    tenantGlobalizationProfile: any;
    marketTranslation: any;
    currencyDefinition: any;
    fxRateSnapshot: any;
    marketCategoryAvailability: any;
    monetizationPlan: any;
    monetizationPlanVersion: any;
    planEntitlement: any;
    monetizationPriceVersion: any;
    billingAccount: any;
    monetizationSubscription: any;
    subscriptionItem: any;
    subscriptionChange: any;
    monetizationUsageMeter: any;
    monetizationUsageRecord: any;
    financialPricingRule: any;
    commissionRule: any;
    financialPromotion: any;
    promotionRedemption: any;
    financialLedgerEntry: any;
    effectiveLedgerEntry: PrismaPackage.PrismaClient["effectiveLedgerEntry"];
    tenderCorrection: PrismaPackage.PrismaClient["tenderCorrection"];
    refundRecord: any;
    financialCreditGrant: any;
    financialCreditConsumption: any;
    financialSettlement: any;
    financialPayout: any;
    aiCostConfiguration: any;
    aICostConfiguration: PrismaPackage.PrismaClient["aICostConfiguration"];
    aiCostReceipt: any;
    aICostReceipt: PrismaPackage.PrismaClient["aICostReceipt"];
    aIProviderBudget: PrismaPackage.PrismaClient["aIProviderBudget"];
    aIProviderCall: PrismaPackage.PrismaClient["aIProviderCall"];
    financialMetricSnapshot: any;
    unitEconomicsSnapshot: any;
    paymentWebhookEvent: any;
    referralProgram: any;
    referralProgramVersion: any;
    referralCode: any;
    referral: any;
    referralTransition: any;
    growthReward: any;
    growthRiskAssessment: any;
    growthCampaign: any;
    growthCampaignReference: any;
    growthCampaignBooking: any;
    growthChallenge: any;
    challengeProgress: any;
    challengeProgressEvent: any;
    attributionTouch: any;
    growthExperiment: any;
    experimentVariant: any;
    experimentAssignment: any;
    growthEvent: any;
    growthMetricSnapshot: any;
    growthInvite: any;
    growthStreak: any;
    customerLifecycleState: any;
    audienceDefinition: any;
    audienceMembership: any;
    governancePolicy: any;
    governancePolicyVersion: any;
    policyEvaluation: any;
    humanOverride: any;
    governanceDispute: any;
    disputeTransition: any;
    governanceAppeal: any;
    consentRecord: any;
    privacyRequest: any;
    privacyRequestTransition: any;
    retentionPolicy: any;
    enforcementAction: any;
    governanceEvent: any;
    $executeRaw: PrismaPackage.PrismaClient["$executeRaw"];
    $executeRawUnsafe: PrismaPackage.PrismaClient["$executeRawUnsafe"];
    $queryRaw: PrismaPackage.PrismaClient["$queryRaw"];
    $queryRawUnsafe: any;
    $transaction: any;
  };
};

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  // Keep the existing service-facing delegate names mapped to generated Prisma
  // model names. The legacy adapter signatures are unchanged.
  get aiRun(): any {
    return this.aIRun;
  }
  get aiTraceEvent(): any {
    return this.aITraceEvent;
  }
  get aiEvaluation(): any {
    return this.aIEvaluation;
  }
  get aiSafetyIncident(): any {
    return this.aISafetyIncident;
  }
  get aiKillSwitch(): any {
    return this.aIKillSwitch;
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }
  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
