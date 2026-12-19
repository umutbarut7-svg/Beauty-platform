import {
  ticketDesk,
  readAppointmentFormulas,
  readAppointmentMaterials,
  readFormulaDraft,
  readMaterialContext,
  readMaterialProducts,
  readMaterialBarcode,
  readMaterialSuggestions,
  recordAppointmentMaterials,
  previewAppointmentMaterials,
  type AppointmentConsumptionInput,
  type MvpApiClient,
} from "@beauty-platform/types";

type Api = Pick<MvpApiClient, "request">;
export type UncertainTicket = { businessId: string; appointmentId: string };

export async function attemptOperatorTicket(
  api: Api,
  businessId: string,
  appointment: ticketDesk.Appointment,
) {
  try {
    const ticketId = await ticketDesk.issue(api, businessId, appointment);
    return { status: "CONFIRMED" as const, ticketId };
  } catch (error) {
    return {
      status: "UNCERTAIN" as const,
      scope: { businessId, appointmentId: appointment.id },
      error,
    };
  }
}

export async function readOperatorTicketProof(
  api: Api,
  businessId: string,
  target?: string,
  uncertain?: UncertainTicket,
) {
  if (
    uncertain &&
    (uncertain.businessId !== businessId || uncertain.appointmentId !== target)
  )
    throw new Error(
      "Bekleyen adisyon doğrulamasının işletmesi veya randevusu değiştirilemez.",
    );
  return ticketDesk.readIssued(api, businessId, target);
}

// All reads/writes reuse the existing validated contracts. Operator is bound
// once for this appointment — a limited account uses only its dedicated
// stock-only preview, never a manager/cost endpoint.
export function materialScope(
  api: Api,
  businessId: string,
  appointmentId: string,
  operator = false,
) {
  return {
    context: () =>
      readMaterialContext(api, businessId, appointmentId, operator),
    products: (after?: string, query?: string) =>
      readMaterialProducts(
        api,
        businessId,
        appointmentId,
        after,
        query,
        operator,
      ),
    barcode: (code: string) =>
      readMaterialBarcode(api, businessId, appointmentId, code, operator),
    suggestions: (serviceId: string) =>
      readMaterialSuggestions(
        api,
        businessId,
        appointmentId,
        serviceId,
        operator,
      ),
    formulas: (after?: string) =>
      readAppointmentFormulas(api, businessId, appointmentId, operator, after),
    formulaDraft: (sourceId: string, serviceId: string) =>
      readFormulaDraft(
        api,
        businessId,
        appointmentId,
        sourceId,
        serviceId,
        operator,
      ),
    preview: (payload: AppointmentConsumptionInput) =>
      previewAppointmentMaterials(
        api,
        businessId,
        appointmentId,
        payload,
        operator,
      ),
    record: (payload: AppointmentConsumptionInput) =>
      recordAppointmentMaterials(
        api,
        businessId,
        appointmentId,
        payload,
        operator,
      ),
    receipt: () =>
      readAppointmentMaterials(api, businessId, appointmentId, operator),
  };
}

export type OperatorPermissionChange =
  | { kind: "grant"; email: string }
  | { kind: "revoke"; id: string; email: string; grantedAt?: string };

export async function applyOperatorPermission(
  api: Api,
  businessId: string,
  change: OperatorPermissionChange,
) {
  if (change.kind === "grant")
    return ticketDesk.grant(api, businessId, change.email);
  // Do not revoke a later authorization period using an old list entry.
  if (!change.grantedAt)
    throw new Error("Yetki dönemi doğrulanamadı. Listeyi yenileyin.");
  return ticketDesk.revoke(api, businessId, change.id, change.grantedAt);
}
