"use client";
import {useState} from "react";
import {callbackUpdate} from "./CallbackDialog";

export default function ClaimCallback({id,updatedAt}:{id:string;updatedAt:string}){
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  async function take(){
    setBusy(true);setError("");
    try{
      const response=await fetch("/api/pbx/requests/personal",{method:"PATCH",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({action:"claim",id,updatedAt})});
      if(response.status===409)setError("Dit verzoek is al opgepakt of gewijzigd.");
      else if(!response.ok)throw Error();
    }catch{setError("Overname niet bevestigd. Controleer het verzoek in Telefonie.");}
    finally{setBusy(false);window.dispatchEvent(new Event(callbackUpdate));}
  }
  return <div className="flex flex-wrap items-center gap-2 text-sm">
    <span className="font-medium text-primary">Algemeen · Anja en Trudie</span>
    <button type="button" disabled={busy} className="rounded-lg bg-primary px-3 py-2 text-white disabled:opacity-50" onClick={take}>
      {busy?"Bezig…":"Ik pak dit op"}
    </button>
    {error&&<span role="alert" className="text-red-700">{error}</span>}
  </div>;
}
