import {opportunityLabels, topicLabel, type VoiceMessage} from "@/lib/pbx/voiceMessage";

export default function VoiceMessageCard({message}:{message?:VoiceMessage|null}){
  if(!message) return null;
  const label=opportunityLabels[message.opportunity];
  const start=message.evidence ? message.transcript.indexOf(message.evidence) : -1;
  const end=start+message.evidence.length;
  return <section aria-label="Ingesproken bericht" className="my-2 rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm text-gray-800">
    <div className="flex flex-wrap items-center gap-2">
      <strong>{topicLabel(message.topic)}</strong>
      {label&&<span className="rounded-md bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-950">Mogelijke kans · {label}</span>}
    </div>
    <p className="my-1.5 break-words leading-relaxed" dir="auto">{start<0?message.transcript:<>{message.transcript.slice(0,start)}<mark className="bg-amber-100 text-inherit">{message.evidence}</mark>{message.transcript.slice(end)}</>}</p>
    <p className="text-xs text-gray-600">Automatisch uitgeschreven door Codex. Controleer bij twijfel de opname.</p>
  </section>;
}
