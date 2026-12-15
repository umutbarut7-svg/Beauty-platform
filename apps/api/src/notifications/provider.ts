export interface ProviderMessage {
  notificationId: string;
  channel: string;
  recipient: string;
  subject?: string;
  body: string;
}
export interface ProviderResult {
  providerMessageId: string;
  delivered: boolean;
}
export interface NotificationProvider {
  readonly name: string;
  supports(channel: string): boolean;
  validateConfig(config: unknown): void;
  send(message: ProviderMessage): Promise<ProviderResult>;
}
/** IN_APP is persisted locally; it never pretends to contact an external provider. */
export class InAppNotificationProvider implements NotificationProvider {
  readonly name = "internal-in-app";
  supports(c: string) {
    return c === "IN_APP";
  }
  validateConfig() {}
  async send(m: ProviderMessage) {
    return { providerMessageId: `in-app:${m.notificationId}`, delivered: true };
  }
}

export type TransactionalChannel = "EMAIL" | "SMS" | "PUSH";
export const TRANSACTIONAL_DELIVERY_TRANSPORT = Symbol(
  "TRANSACTIONAL_DELIVERY_TRANSPORT",
);

/** A deployment supplies a trusted transport. The API never accepts a transport URL or raw credentials from tenants. */
export interface TransactionalDeliveryTransport {
  providers: Readonly<Record<"EMAIL" | "SMS", string> & { PUSH?: string }>;
  allows?(
    channel: TransactionalChannel,
    businessId: string,
    secretReference: string,
  ): boolean;
  send(
    message: ProviderMessage & {
      businessId: string;
      channel: TransactionalChannel;
      secretReference: string;
      idempotencyKey: string;
      userId?: string;
    },
  ): Promise<{ providerMessageId: string }>;
}
