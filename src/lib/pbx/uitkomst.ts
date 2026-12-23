import {createHash} from "node:crypto";
import {normalizePbxPhone} from "./core";
export type Evidence={key:string;at:number;line:string;fingerprint:string;connected:boolean};
type Row={id:string;timestamp:Date;callerNumber:string;destinationNumber:string};
export function matches(x:Evidence,c:Row){
  const number=normalizePbxPhone(c.callerNumber);
  return !!number && normalizePbxPhone(c.destinationNumber)===x.line &&
    Math.abs(c.timestamp.getTime()-x.at)<=2500 &&
    createHash("sha256").update(x.key+number).digest("hex")===x.fingerprint;
}
export function outcome(connected:boolean,kind:string|undefined){
  if(connected)return "completed";
  return kind==="callback" || kind==="viewing" ? "requested" : "no-answer";
}
export const prefix="desk-result:";
export function outcomes(rows:{id:string;callId:string}[]){
  return new Map(rows.map(row=>[row.id.slice(prefix.length),row.callId.split(":")[0]]));
}
export function reasonFilter(results:Map<string,string>,reason:string){
  const selected=[...results].filter(([,r])=>r===reason).map(([id])=>id);
  return {OR:[{id:{in:selected}},{id:{notIn:[...results.keys()]},reason}]};
}
