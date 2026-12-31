import { notFound } from "next/navigation";
import { identity } from "@/lib/werkdag/store";
import Werkdag from "./Werkdag";
export default async function Page() {
  if (!(await identity())) notFound();
  return <Werkdag />;
}
