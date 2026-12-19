import { notFound } from "next/navigation";

type PublicPolicyProps = {
  title: string;
  text: string | undefined;
};

export function PublicPolicy({ title, text }: PublicPolicyProps) {
  const document = text?.trim();
  if (!document) notFound();

  return (
    <main style={{ maxWidth: "70ch", margin: "2rem auto", padding: "0 1rem" }}>
      <h1>{title}</h1>
      <div
        data-orzell-policy-document=""
        style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
      >
        {document}
      </div>
    </main>
  );
}
