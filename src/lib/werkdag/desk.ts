import { kinds } from "./core";

export type Desk = {
  start: number;
  revision: number;
  mode: "pin" | "pause" | "auto";
  work: string;
  project: string;
};

export function currentDesk(d: Desk | undefined, w?: { start: number } | null) {
  return d && d.start === w?.start ? d : undefined;
}

export function changeDesk(
  previous: Desk | undefined,
  start: number,
  input: Partial<Desk>,
) {
  const revision = previous?.revision ?? 0;
  if (input.revision !== revision) return;
  const { mode, work, project } = input;
  const stamp = { start, revision: revision + 1 };
  if (mode === "auto") return { ...stamp, mode, work: "", project: "" } as Desk;
  if (mode === "pause")
    return {
      ...stamp,
      mode,
      work: previous?.work || "",
      project: previous?.project || "",
    } as Desk;
  if (
    mode === "pin" &&
    project &&
    typeof project === "string" &&
    work &&
    kinds.includes(work) &&
    !["Pauze", "Telefoon"].includes(work)
  )
    return { ...stamp, mode, work, project } as Desk;
}

// Older extension versions can only report automatic suggestions.
export function acceptsSample(
  d: Desk | undefined,
  work: string,
  project: string,
  revision?: number,
) {
  if (!d) return !revision;
  if (d.mode === "auto") return revision == null || revision === d.revision;
  return (
    revision === d.revision &&
    (work === "Stop" ||
      (d.mode === "pin" && d.project === project && d.work === work))
  );
}
