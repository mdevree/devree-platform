type Opportunity = {
  status: string;
  taskId: string | null;
  draftStatus: string | null;
  draftText: string | null;
};
export function chanceInWork(status: string, current: boolean) {
  return status === "picked_up" || (status === "open" && current);
}
export function chanceActions(o: Opportunity, current: boolean) {
  const open = o.status === "open" && current;
  const inWork = chanceInWork(o.status, current);
  return {
    pickup: open && !o.taskId,
    dismiss: open,
    draft:
      inWork && !o.draftText && (!o.draftStatus || o.draftStatus === "failed"),
    call: inWork,
  };
}
