import { kinds } from "./core";

export type Desk = {
  history?: { project: string; work: string }[];
  since?: number;
  label?: string;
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
  input: Partial<Desk> & { back?: boolean },
) {
  const revision = previous?.revision ?? 0;
  if (input.revision !== revision) return;
  const { mode, work, project } = input;
  const stamp = { start, revision: revision + 1 };
  const history = previous?.history ?? [];
  if (
    input.back &&
    (mode !== "pin" ||
      !history.length ||
      history[0].project !== project ||
      history[0].work !== work)
  )
    return;
  if (mode === "auto") return { ...stamp, mode, work: "", project: "" } as Desk;
  if (mode === "pause")
    return {
      ...stamp,
      mode,
      history,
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
  ) {
    const changed =
      previous?.project &&
      (previous.project !== project || previous.work !== work);
    const stack = input.back
      ? history.slice(1)
      : changed && previous
        ? [
            { project: previous.project, work: previous.work },
            ...history,
          ].slice(0, 12)
        : history;
    return { ...stamp, mode, work, project, history: stack } as Desk;
  }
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
