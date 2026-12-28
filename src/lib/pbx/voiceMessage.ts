export const topics = ["verkoop","waardebepaling","taxatie","aankoop","verhuur","bezichtiging",
  "huur","bieding","afspraak","dossier","terugbellen","overig","onduidelijk"] as const;
export const opportunities = ["verkoop","waardebepaling","taxatie","aankoop","verhuur"] as const;

export type VoiceMessage = {
  topic: string; opportunity: string; transcript: string; evidence: string;
};
export const voiceFields = {topic:true,opportunity:true,transcript:true,evidence:true} as const;

const clean = (x:unknown,max:number): x is string =>
  typeof x==="string" && x.length<=max && !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(x) && x.trim()===x;

export function parseVoiceMessage(input:unknown) {
  if(!input || typeof input!=="object") return null;
  const {callId,recordingHash,topic,opportunity,transcript,evidence} = input as Record<string,unknown>;
  if(!clean(callId,40) || !/^[a-f0-9]{40}$/.test(callId) ||
     !clean(recordingHash,64) || !/^[a-f0-9]{64}$/.test(recordingHash) ||
     !clean(topic,24) || !topics.some(t=>t===topic) ||
     !clean(transcript,5000) || !transcript || !clean(evidence,240) ||
     !clean(opportunity,24)) return null;
  if(opportunity==="geen" ? evidence!=="" :
    !opportunities.some(t=>t===opportunity) || evidence.length<8 ||
    !transcript.includes(evidence) || /\[onverstaanbaar\]/i.test(evidence)) return null;
  return {callId,recordingHash,topic,opportunity,transcript,evidence};
}

export function eligibleVoiceRequest(row:{
  kind:string;recordingHash:string|null;recordingDeletedAt:Date|null;
  task:{completedAt:Date|null;status:string}|null;
},hash:string,now=Date.now()) {
  return row.kind==="callback" && !!row.task && row.recordingHash===hash && !row.recordingDeletedAt &&
    !(row.task?.status==="afgerond" && row.task.completedAt && +row.task.completedAt<now-30*86400000);
}

export const opportunityLabels:Record<string,string> = {
  verkoop:"Verkoopopdracht", waardebepaling:"Waardebepaling", taxatie:"Taxatieopdracht",
  aankoop:"Aankoopbegeleiding", verhuur:"Verhuuropdracht"
};
export const topicLabel=(topic:string)=>topic.charAt(0).toUpperCase()+topic.slice(1);
