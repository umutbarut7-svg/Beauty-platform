// Conservative vocabulary for the hair-only visual MVP, not a general semantic
// relevance score. Unknown, negated and mixed requests require clarification.
export type HairServiceKind =
  "CUT" | "COLOR" | "EXTENSIONS" | "CARE" | "STYLING";

const operations: ReadonlyArray<readonly [HairServiceKind, RegExp]> = [
  ["CUT", /\b(?:kesim|kesimi|kesimini|kesimine|haircuts?)\b|\bhair cuts?\b/],
  [
    "COLOR",
    /\b(?:boya|boyama|boyasi|boyasini|renklendirme|renklendirmesi|facelight|face light|babylights?|balyaj|ombre|sombre|rofle|coloring|colouring|highlights?)\b/,
  ],
  [
    "EXTENSIONS",
    /\b(?:kaynak|kaynagi|kaynagini|extensions?)\b|\bsac(?:imi|larimi)? uzat(?:ma|mak)\b/,
  ],
  ["CARE", /\b(?:bakim|bakimi|bakimini|care|keratin)\b/],
  [
    "STYLING",
    /\b(?:fon|fonu|topuz|topuzu|masa|sekillendirme|styling|blowdry)\b|\bblow dry\b/,
  ],
];

function normalize(text: string) {
  return text
    .toLocaleLowerCase("tr-TR")
    .replaceAll("ı", "i")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function kinds(text: string): HairServiceKind[] | null {
  const value = normalize(text);
  // Do not reinterpret a negated request or match other body areas to hair.
  if (
    /\b(?:istemiyorum|istemem|istemiyoruz|istemiyor|haric|degil|olmadan|istemeyen|olmasin|yapma|without|not|no|sakal\w*|tirnak\w*|cilt\w*|yuz|vucut|ayak|dis|kas|kirpik\w*|beard\w*|nails?|skin|eyelash\w*)\b/.test(
      value,
    )
  )
    return null;
  return operations
    .filter(([, pattern]) => pattern.test(value))
    .map(([kind]) => kind);
}

export function resolveVisualServiceKind(
  intent: string,
  target: string,
  searchQuery: string,
): HairServiceKind | null {
  const requested = kinds(`${intent}\n${target}`);
  const planned = kinds(searchQuery);
  // The model's query cannot invent or override the user's requested operation.
  return requested?.length === 1 &&
    planned?.length === 1 &&
    requested[0] === planned[0]
    ? requested[0]!
    : null;
}

export function compatibleVisualService(kind: HairServiceKind, name: string) {
  const candidate = kinds(name);
  // A compound or unclassified catalog title is not evidence of suitability.
  return candidate?.length === 1 && candidate[0] === kind;
}

// An explicit technique or series must be visible in the published title.
// Compare within each dimension. A generic query may retrieve candidates,
// but a conflicting query must not replace the customer's choice.
const dimensions: Partial<Record<HairServiceKind, RegExp[][]>> = {
  EXTENSIONS: [
    [/\bmikro\b/, /\bhayalet\b/, /\bbant\b/, /\bv ?light\b/],
    [/\bsilver\b/, /\bgold\b/, /\bblack\b/],
  ],
  COLOR: [
    [
      /\bombre\b/,
      /\bsombre\b/,
      /\bbalyaj\b/,
      /\bface ?light\b/,
      /\bbabylights?\b/,
      /\brofle\b/,
      /\bdip\b/,
      /\bkomple\b/,
    ],
  ],
  STYLING: [[/\b(?:fon|fonu|blow ?dry)\b/, /\btopuz(?:u)?\b/, /\bmasa\b/]],
};

// Do not add a removal, repair, renewal or lightening step by implication.
const extraSteps: Partial<Record<HairServiceKind, RegExp[]>> = {
  EXTENSIONS: [
    /\b(?:sok|sokum|sokme)\b/,
    /\b(?:yenileme|yenile)\b/,
    /\btamir\b/,
  ],
  COLOR: [/\b(?:acma|acici)\b/],
};

export function visualCatalogFilter(
  intent: string,
  target: string,
  query: string,
) {
  const kind = resolveVisualServiceKind(intent, target, query);
  if (!kind) return null;
  const requested = normalize(intent + " " + target);
  const planned = normalize(query);
  const constraints: RegExp[] = [];
  for (const group of dimensions[kind] ?? []) {
    const selected = group.filter((pattern) => pattern.test(requested));
    const inferred = group.filter((pattern) => pattern.test(planned));
    if (selected.length > 1 || inferred.length > 1) return null;
    const explicit = selected[0];
    if (explicit && inferred[0] && explicit !== inferred[0]) return null;
    if (explicit) constraints.push(explicit);
  }
  const steps = extraSteps[kind] ?? [];
  if (steps.some((step) => step.test(planned) && !step.test(requested)))
    return null;
  return (name: string) => {
    if (!compatibleVisualService(kind, name)) return false;
    const title = normalize(name);
    return (
      constraints.every((pattern) => pattern.test(title)) &&
      steps.every((step) => step.test(title) === step.test(requested)) &&
      (dimensions[kind] ?? []).every(
        (group) => group.filter((pattern) => pattern.test(title)).length <= 1,
      )
    );
  };
}
