import type { Metadata } from "next";
import { PublicPolicy } from "../_components/PublicPolicy";

const title = "Hesap ve veri silme";

export const metadata: Metadata = { title: `${title} · ORZELL` };
export const dynamic = "force-dynamic";

export default function Page() {
  return (
    <PublicPolicy
      title={title}
      text={process.env.ORZELL_PUBLIC_DATA_DELETION_TEXT}
    />
  );
}
