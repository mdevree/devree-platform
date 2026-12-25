import { conceptView } from "@/lib/profile/review";
import NoteReview from "./NoteReview";

export default function AutomaticNote({
  note,
  callId,
}: {
  note: string;
  callId?: string;
}) {
  const parsed = conceptView(note);
  if (!parsed)
    return (
      <>
        <p className="mb-1 font-semibold">
          {note.includes(
            "Selectie uit spraakherkenning. Controleer afspraken vóór gebruik.",
          )
            ? "Lokale spraakherkenning · concept 201"
            : "Automatisch concept · 201"}
        </p>
        <p className="whitespace-pre-wrap">{note}</p>
      </>
    );
  return (
    <>
      <p className="mb-1 font-semibold">
        {parsed.topic && parsed.topic !== "Overig"
          ? parsed.topic + " · Codex"
          : "Codex · rechtstreeks beluisterd"}
      </p>
      <p>{parsed.parts.core}</p>
      {parsed.wish && (
        <p className="mt-2">
          <strong>Woonwens</strong> — {parsed.wish}
        </p>
      )}
      {parsed.parts.next && (
        <p className="mt-2">
          <strong>Vervolg</strong> — {parsed.parts.next}
        </p>
      )}
      {parsed.parts.check && (
        <p className="mt-2">
          <strong>Te controleren</strong> — {parsed.parts.check}
        </p>
      )}
      {callId && <NoteReview key={callId} callId={callId} note={note} />}
      {parsed.history && (
        <details className="mt-3 border-t border-emerald-200 pt-2 text-xs text-gray-600">
          <summary className="cursor-pointer py-1 font-medium">
            Eerdere notitie bekijken
          </summary>
          <p className="whitespace-pre-wrap pt-2">{parsed.history}</p>
        </details>
      )}
    </>
  );
}
