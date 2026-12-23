import {normalizePbxPhone} from "./core";
export type Extension="602"|"604"|"605";
export type Device="auto"|"balie"|"mobiel";
export const devices=["602","604","605"] as const;
export const slot=(id:Extension)=>"pbx.click.job."+id;
export const preference=(id:Extension)=>"pbx.click.device."+id;
export function choice(id:Extension,value:unknown):Device{
  return id==="602"?"auto":value==="mobiel"?"mobiel":"balie";
}
export function target(raw:unknown) {
  const num=normalizePbxPhone(raw)?.replace(/^\+31/,"0");
  if(!num || !/^0(?:[1-57]\d{8}|6[1-58]\d{7}|8[58]\d{7})$/.test(num))return null;
  return ["0103076134","0181611919"].includes(num)?null:num;
}
export const probeKey="pbx.click.probe";
export const probeNumber="probe-010";
export function allowedProbe(config:unknown,employee:Extension,now:number) {
  const grant=config as {requestId?:unknown;expires?:unknown}|null;
  if(employee!=="602"||typeof grant?.requestId!=="string"||!/^[a-zA-Z0-9_-]{1,90}$/.test(grant.requestId)
    ||typeof grant.expires!=="number"||grant.expires<=now||grant.expires>now+86400000)return null;
  return grant.requestId;
}
export type Job={id:string;employee:Extension;device:Device;state:string;at:number;number?:string;via?:string};
export function valid(job:Job,now:number){
  return job && job.state==="pending" && devices.includes(job.employee)
    && choice(job.employee,job.device)===job.device && /^[a-f0-9]{32}$/.test(job.id)
    && !!job.number && (target(job.number)===job.number || (job.number===probeNumber && job.employee==="602" && job.device==="auto"))
    && now>=job.at && now-job.at<10000;
}
