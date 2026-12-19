import {
  visualFindingFields,
  readVisualFindings,
  type VisualArea,
  type ExpertReportText,
} from "@beauty-platform/types";

const limits = {
  HAIR: "İşlem geçmişi ve saç dayanıklılığı yalnızca görüntüden doğrulanamaz.",
  SKIN: "Gerçek nem düzeyi görüntüden ölçülmez. Kozmetik görünüm tıbbi tanı değildir.",
  NAIL: "Tırnağın mekanik dayanıklılığı görüntüden ölçülmez. Kozmetik görünüm tıbbi tanı değildir.",
};

export function VisualReportText({
  report,
  area,
  status = "PLAN",
  onPlanStep,
}: {
  report: ExpertReportText;
  area: VisualArea;
  status?: "PLAN" | "NEEDS_INFORMATION";
  onPlanStep?: (step: string) => void;
}) {
  const groups = [
    { title: "Gözlemler", lines: report.observations },
    { title: "Bakım önerileri", lines: report.steps },
    { title: "Sınırlamalar", lines: report.limitations },
  ];
  const findings = report.findings
    ? readVisualFindings(report.findings, area, status)
    : null;
  return (
    <>
      {findings && (
        <div className="passport-visit-products">
          <h4>Alan bazlı görsel bulgular</h4>
          <p>AI ön değerlendirmesi · Uzman onayı değildir.</p>
          <dl>
            {Object.entries(visualFindingFields(findings.area)).map(
              ([key, field]) => (
                <div key={key}>
                  <dt>{field.label}</dt>
                  <dd>{field.values[findings.values[key]!]}</dd>
                </div>
              ),
            )}
          </dl>
          <p>
            {limits[findings.area]} Görselde belirgin olmayan bir bulgu kesin
            olarak bulunmadığı anlamına gelmez.
          </p>
        </div>
      )}
      {groups
        .filter((group) => group.lines.length)
        .map((group) => (
          <div key={group.title}>
            <h4>{group.title}</h4>
            <ul>
              {group.lines.map((line, index) => (
                <li key={index}>
                  {line}
                  {status === "PLAN" &&
                    group.title === "Bakım önerileri" &&
                    onPlanStep &&
                    line.trim() &&
                    line.length <= 220 && (
                      <button
                        type="button"
                        className="customer-secondary"
                        onClick={() => onPlanStep(line)}
                      >
                        Takvimime ekle
                      </button>
                    )}
                </li>
              ))}
            </ul>
          </div>
        ))}
    </>
  );
}
