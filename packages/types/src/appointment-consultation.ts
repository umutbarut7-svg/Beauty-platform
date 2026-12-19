/** Explicit, optional request shared with the booked business; not a medical or AI decision. */
export const EXPERT_CONSULTATION_NOTE =
  "İşlem öncesinde kişisel uzman değerlendirmesi rica ediyorum.";

/** Only project the fixed request; never expose arbitrary appointment notes in list responses. */
export function expertConsultationFields(note: unknown): {
  requestsExpertConsultation?: true;
} {
  return note === EXPERT_CONSULTATION_NOTE
    ? { requestsExpertConsultation: true }
    : {};
}

export function readExpertConsultationFields(value: unknown): {
  requestsExpertConsultation?: true;
} {
  if (value === undefined || value === false) return {};
  if (value !== true) throw new Error("Invalid expert consultation request");
  return { requestsExpertConsultation: true };
}
