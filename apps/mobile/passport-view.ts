import type { Area } from "./care-plan";

// The Passport hands off only the selected area, never photo IDs, signed
// preview URLs, targets, report content or any authorization token.
export function passportConsultationArea(value: unknown): Area | null {
  switch (value) {
    case "HAIR":
      return "hair";
    case "SKIN":
      return "skin";
    case "NAIL":
      return "nail";
    default:
      return null;
  }
}
export type PassportSection = "history" | "photos" | "products" | "program";
export type PassportView = {
  section: PassportSection;
  expandedId?: string;
  photoId?: string;
};
export const initialPassportView: PassportView = { section: "history" };
export type PassportViewAction =
  | { type: "section"; section: PassportSection }
  | { type: "record"; id: string }
  | { type: "clearRecords" }
  | { type: "openPhoto"; id: string }
  | { type: "closePhoto"; id: string | undefined };

// A private gallery can be opened only by selecting a result explicitly.
// Changing section/record drops the old gallery; stale close events cannot
// dismiss a different result opened later.
export function passportView(
  state: PassportView,
  action: PassportViewAction,
): PassportView {
  switch (action.type) {
    case "section":
      return state.section === action.section
        ? state
        : { section: action.section };
    case "clearRecords":
      return { section: state.section };
    case "record":
      if (state.section === "products" || state.section === "program")
        return state;
      if (state.section === "photos")
        return {
          section: state.section,
          photoId: state.photoId === action.id ? undefined : action.id,
        };
      return {
        section: state.section,
        expandedId: state.expandedId === action.id ? undefined : action.id,
      };
    case "openPhoto":
      return state.section === "history" && state.expandedId === action.id
        ? { ...state, photoId: action.id }
        : state;
    case "closePhoto":
      return state.photoId === action.id
        ? { ...state, photoId: undefined }
        : state;
  }
}
