import type { Db } from "./audit";
import { logChange } from "./audit";
import { reviewEmail } from "../listingSearch";
export const rolloutKey = "office_review_rollout";
export const modes = ["meten", "proef", "kantoor"] as const;
type Mode = (typeof modes)[number];
export type Options = {
  notes: Mode;
  seller: Mode;
  questions: boolean;
  version: number;
};
const defaults: Options = {
  notes: "proef",
  seller: "proef",
  questions: true,
  version: 0,
};
export async function readOptions(tx: Db) {
  const row = await tx.appSetting.findUnique({ where: { key: rolloutKey } });
  return (row?.value as Options | null) || defaults;
}
export async function suggestions(tx: Db, email: string) {
  const o = await readOptions(tx);
  const allowed = (m: Mode) =>
    m === "kantoor" || (m === "proef" && email.toLowerCase() === reviewEmail);
  return { actions: allowed(o.notes), feedback: allowed(o.seller) };
}
export async function configure(tx: Db, v: Options, actor: string) {
  if (
    !v ||
    !modes.includes(v.notes) ||
    !modes.includes(v.seller) ||
    typeof v.questions !== "boolean"
  )
    return false;
  await tx.appSetting.upsert({
    where: { key: rolloutKey },
    create: { key: rolloutKey, value: defaults },
    update: {},
  });
  await tx.$queryRaw`SELECT id FROM app_settings WHERE \`key\`=${rolloutKey} FOR UPDATE`;
  const old = await readOptions(tx);
  if (old.version !== v.version) return false;
  const next = {
    notes: v.notes,
    seller: v.seller,
    questions: v.questions,
    version: v.version + 1,
  };
  await tx.appSetting.update({
    where: { key: rolloutKey },
    data: { value: next },
  });
  await logChange(
    tx,
    "instelling",
    rolloutKey,
    actor,
    "proefinstellingen",
    old,
    next,
  );
  return true;
}
