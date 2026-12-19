export class ApiError extends Error {
  constructor(public readonly status: number) {
    super(
      status === 401
        ? "Oturum süresi doldu. Yeniden giriş yapın."
        : status === 403
          ? "Bu işlem için yetkiniz yok."
          : status === 409
            ? "Kayıt değişti veya bu işlem daha önce tamamlandı. Yenileyin."
            : status === 429
              ? "İstek sınırına ulaşıldı. Lütfen daha sonra yeniden deneyin."
              : status === 503
                ? "Bu özellik şu anda kullanılamıyor."
                : "İşlem tamamlanamadı. Bilgileri kontrol edip yeniden deneyin.",
    );
  }
}

/** Memory-only session. No token, payload or provider URL is logged or persisted. */
export class MvpApiClient {
  #accessToken = "";
  #refreshToken = "";
  private generation = 0;
  private readonly expirationListeners = new Set<() => void>();
  onSessionExpired(listener: () => void) {
    this.expirationListeners.add(listener);
    return () => {
      this.expirationListeners.delete(listener);
    };
  }
  readonly baseUrl: string;
  constructor(
    baseUrl: string,
    private readonly transport: typeof fetch = (...args) =>
      globalThis.fetch(...args),
  ) {
    const url = new URL(baseUrl);
    if (
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      (url.protocol !== "https:" &&
        !(
          url.protocol === "http:" &&
          ["localhost", "127.0.0.1", "[::1]", "10.0.2.2"].includes(url.hostname)
        ))
    )
      throw new Error("API bağlantısı HTTPS kullanmalıdır.");
    this.baseUrl = baseUrl.replace(/\/$/, "");
  }
  private pendingReads = new Map<string, Promise<unknown>>();
  clear() {
    this.pendingReads.clear();
    this.#accessToken = "";
    this.#refreshToken = "";
    this.generation++;
  }
  async signIn(mode: "login" | "register", email: string, password: string) {
    this.clear();
    const generation = this.generation;
    const result = await this.request<{
      accessToken: string;
      refreshToken: string;
      user: { id: string; role: string; email?: string };
    }>(`/auth/${mode}`, "POST", { email, password });
    if (generation !== this.generation) throw new Error("Oturum değişti.");
    // Reject partial or mismatched sign-in receipts before installing either token.
    const validToken = (value: unknown) =>
      typeof value === "string" && value.length > 0 && !/\s/.test(value);
    if (
      !result?.user ||
      typeof result.user.id !== "string" ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(result.user.id) ||
      typeof result.user.role !== "string" ||
      !result.user.role.trim() ||
      (result.user.email !== undefined &&
        (typeof result.user.email !== "string" ||
          result.user.email.trim().toLowerCase() !==
            email.trim().toLowerCase())) ||
      !validToken(result.accessToken) ||
      !validToken(result.refreshToken)
    )
      throw new ApiError(502);
    this.#accessToken = result.accessToken;
    this.#refreshToken = result.refreshToken;
    return { id: result.user.id, role: result.user.role };
  }
  async logout() {
    const refreshToken = this.#refreshToken;
    this.clear();
    if (refreshToken)
      await this.request("/auth/logout", "POST", { refreshToken });
  }
  async request<T>(
    path: string,
    method = "GET",
    body?: unknown,
    options?: { multipart?: boolean; timeoutMs?: number },
  ): Promise<T> {
    if (
      method !== "GET" ||
      body !== undefined ||
      options ||
      !/^\/(?:businesses\/[A-Za-z0-9_-]+\/(?:intelligence\/(?:daily-capacity|recommendations)|financial\/(?:daily-close|revenue-summary)|appointments\/day|products)|mvp\/v1\/customer\/bookings)(?:\?|$)/.test(
        path,
      )
    ) {
      if (method !== "GET") this.pendingReads.clear();
      return this.perform<T>(path, method, body, options);
    }
    const existing = this.pendingReads.get(path);
    if (existing) return existing as Promise<T>;
    const request = this.perform<T>(path, method, body, options);
    this.pendingReads.set(path, request);
    try {
      return await request;
    } finally {
      if (this.pendingReads.get(path) === request)
        this.pendingReads.delete(path);
    }
  }
  private async perform<T>(
    path: string,
    method = "GET",
    body?: unknown,
    options?: { multipart?: boolean; timeoutMs?: number },
  ): Promise<T> {
    if (!path.startsWith("/") || path.startsWith("//") || /[\\\r\n]/.test(path))
      throw new Error("Invalid API path");
    const generation = this.generation;
    const response = await this.transport(`${this.baseUrl}${path}`, {
      method,
      headers: {
        ...(body === undefined || options?.multipart
          ? {}
          : { "content-type": "application/json" }),
        ...(this.#accessToken
          ? { authorization: `Bearer ${this.#accessToken}` }
          : {}),
      },
      ...(body === undefined
        ? {}
        : {
            body: options?.multipart
              ? (body as FormData)
              : JSON.stringify(body),
          }),
      signal: AbortSignal.timeout(
        Math.min(60000, Math.max(1000, options?.timeoutMs ?? 15000)),
      ),
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
    });
    if (generation !== this.generation) throw new Error("Oturum değişti.");
    if (!response.ok) {
      if (response.status === 401) {
        // Background reads can handle errors locally. The owning screen still
        // needs to discard authenticated state, once per signed-in generation.
        const signedIn = Boolean(this.#accessToken);
        this.clear();
        if (signedIn) for (const notify of this.expirationListeners) notify();
      }
      throw new ApiError(response.status);
    }
    if (response.status === 204) return undefined as T;
    const result = (await response.json()) as T;
    // A logout or another request's 401 may occur while the body is streaming.
    if (generation !== this.generation) throw new Error("Oturum değişti.");
    return result;
  }
}

export interface MvpCatalog {
  inventoryAvailable?: boolean;
  id: string;
  name: string;
  timezone?: string;
  isVerified: boolean;
  description?: string | null;
  logoUrl?: string | null;
  coverImageUrl?: string | null;
  services: Array<{
    id: string;
    name: string;
    description?: string | null;
    price: string;
    currency: string;
    durationMinutes: number;
    categoryId?: string;
    serviceGroup?: string | null;
    subgroup?: string | null;
    series?: string | null;
    modelName?: string | null;
    catalogPhotoUrl?: string | null;
    measure?: string | null;
  }>;
  locations: Array<{ id: string; name: string; city?: string }>;
  staff: Array<{
    id: string;
    displayName: string;
    title?: string | null;
    portfolioLinks?: string[];
    publicAvatarUrl?: string;
    // Optional during rolling upgrades; absent assignments do not establish branch eligibility.
    locations?: Array<{ locationId: string }>;
    services: Array<{ serviceId: string }>;
  }>;
}
export interface MvpBooking {
  requestsExpertConsultation?: true;
  id: string;
  businessId: string;
  status: string;
  startsAt: string;
  price: string;
  currency: string;
  service: { name: string };
}
export interface MvpResult {
  id: string;
  appointmentId: string;
  businessId: string;
  summary: string;
  createdAt: string;
  satisfaction: { outcome: string } | null;
}
export const CUSTOMER_MVP_STEPS = [
  "Register",
  "AI Intent",
  "Current Photo",
  "Target",
  "Smart Questions",
  "AI Analysis",
  "Result Plan",
  "AI Match",
  "Professional",
  "Booking",
  "Beauty Job",
  "Result",
  "Satisfaction",
  "Beauty Passport",
] as const;
export const BUSINESS_MVP_STEPS = [
  "Register",
  "Verification",
  "Profile",
  "Professionals",
  "Services",
  "Pricing",
  "Availability",
  "Demand",
  "AI Match",
  "Booking",
  "Beauty Job",
  "Result",
  "Revenue",
] as const;
