import { redirect } from "next/navigation";
import { legacyKansen, type Params } from "@/lib/office/hub";
export default async function PreviousKansen({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  redirect(legacyKansen(await searchParams, "vroege-signalen"));
}
