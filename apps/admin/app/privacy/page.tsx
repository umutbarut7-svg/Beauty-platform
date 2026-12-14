import type { Metadata } from "next";
import { PublicPolicy } from "../_components/PublicPolicy";

const title = "Gizlilik bildirimi";

export const metadata: Metadata = { title: `${title} · ORZELL` };
export const dynamic = "force-dynamic";

export default function Page() {
  return (
    <PublicPolicy title={title} text={process.env.ORZELL_PUBLIC_PRIVACY_TEXT} />
  );
}
