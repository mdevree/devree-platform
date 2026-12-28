import { createHash, createPublicKey, verify } from "node:crypto";

export const prefix = "pbxspraak-";
export const digest = (s:string) => createHash("sha256").update(s).digest("hex");

export function approvedNote(body:string, signature:string, key:string|undefined, time=Date.now()) {
  if (!key || !/^[a-zA-Z0-9+/]{86}==$/.test(signature) || Buffer.byteLength(body)>8192) return null;
  try {
    const pub=createPublicKey({key:Buffer.from(key,"base64"),format:"der",type:"spki"});
    if (pub.asymmetricKeyType!=="ed25519" || !verify(null,Buffer.from(body),pub,Buffer.from(signature,"base64"))) return null;
    const d:Record<string,unknown>=JSON.parse(body);
    if(Object.keys(d).filter(k=>k!=="kaart").sort().join(",")!=="at,direction,end,ext,id,note,peer,sent,test,v" ||
       d.v!==1 || d.ext!=="201" || typeof d.test!=="boolean" ||
       typeof d.sent!=="number" || !Number.isInteger(d.sent) || Math.abs(d.sent-time/1000)>120 ||
       typeof d.at!=="number" || !Number.isInteger(d.at) || typeof d.end!=="number" || !Number.isInteger(d.end) ||
       d.end>d.sent+5 || d.at>d.end || d.end-d.at>43200 || time/1000-d.end>=43200 ||
       typeof d.id!=="string" || !/^[a-f0-9]{32}$/.test(d.id) ||
       (d.direction!=="inbound" && d.direction!=="outbound") ||
       typeof d.peer!=="string" || !/^(?:[+]?[0-9]{2,16}|Afgeschermd|Proef)$/.test(d.peer) ||
       (d.test!==(d.peer==="Proef")) || typeof d.note!=="string" || !d.note.trim() || d.note.length>4500 ||
       /[<>\u0000-\u0009\u000b-\u001f]/u.test(d.note)) return null;
    const id=prefix+d.id;
    const from=d.direction==="outbound";
    return {id,callId:id,timestamp:new Date(d.at*1000),direction:d.direction,
      callerNumber:from?d.ext:d.peer,destinationNumber:from?d.peer:d.ext,
      contactName:d.test?"PBX 201 · systeemproef":"PBX 201 · eigen centrale",
      status:"ended",reason:"pbx-201",points:0,
      note:{id:id+"-note",note:d.note,createdBy:"Umbrel · 201"}};
  } catch {return null;}
}
