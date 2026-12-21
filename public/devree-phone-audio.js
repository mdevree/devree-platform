/* Mono PCM16 at 8 kHz, matching Asterisk AudioSocket. No files or recording. */
/* global AudioWorkletProcessor, registerProcessor */
class PhoneAudio extends AudioWorkletProcessor {
  constructor() {
    super();
    this.pcm=new Int16Array(160);
    this.n=0;
    this.queue=[];
    this.offset=0;
    this.running=false;
    this.port.onmessage=({data})=>{
      if(!data.byteLength)return;
      if(this.queue.length>12){this.queue.splice(0,this.queue.length-3);this.offset=0;}
      this.queue.push(new Int16Array(data));
    };
  }
  process(inputs,outputs){
    const mic=inputs[0]?.[0], out=outputs[0]?.[0];
    if(!out)return true;
    if(this.queue.length>=3)this.running=true;
    for(let i=0;i<out.length;i++){
      const frame=this.queue[0];
      if(!frame)this.running=false;
      if(this.running && frame){
        out[i]=frame[this.offset++]/32768;
        if(this.offset>=frame.length){this.queue.shift();this.offset=0;}
      }else out[i]=0;
      this.pcm[this.n++]=Math.round(Math.min(1,Math.max(-1,mic?.[i]||0))*32767);
      if(this.n===160){
        this.port.postMessage(this.pcm.buffer);
        this.n=0;
      }
    }
    return true;
  }
}
registerProcessor("devree-phone",PhoneAudio);
