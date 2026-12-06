import {attenuation,defaultMix} from "./soundscape-model.mjs";

const level={global:.34,regional:.43,local:.58};
const maxLocalVoices=8;
const maxDecodes=3, maxBufferBytes=24*1024*1024;

function loopBuffer(context,input){
  const overlap=Math.min(Math.round(input.sampleRate*.26),Math.floor(input.length/5));
  if(overlap<8)return input;
  const size=input.length-overlap;
  const output=context.createBuffer(input.numberOfChannels,size,input.sampleRate);
  let squares=0,count=0,peak=0;
  for(let i=0;i<input.numberOfChannels;i++){
    const channel=input.getChannelData(i);
    for(let k=0;k<channel.length;k+=8){squares+=channel[k]**2;count++;peak=Math.max(peak,Math.abs(channel[k]));}
  }
  const gain=Math.min(2.2,.76/Math.max(peak,.01),Math.max(.7,.115/Math.max(.015,Math.sqrt(squares/count))));
  for(let i=0;i<input.numberOfChannels;i++){
    const channel=input.getChannelData(i),out=output.getChannelData(i);
    for(let k=0;k<size;k++)out[k]=channel[k]*gain;
    for(let k=0;k<overlap;k++){
      const t=(1-Math.cos(Math.PI*k/(overlap-1)))/2;
      out[k]=gain*(channel[size+k]*(1-t)+channel[k]*t);
    }
  }
  return output;
}

export function createSoundMixer(stateChanged){
  let context,master,buses,compressor,enabled=false,starting=false,pose;
  let sources=[],mix=defaultMix;
  const voices=new Map(),loading=new Map(),buffers=new Map(),failed=new Set();
  let scheduled=false,bufferBytes=0;

  function report(message){
    stateChanged({enabled,starting,playing:voices.size,failed:failed.size,message});
  }
  function prepare(){
    const Audio=window.AudioContext??window.webkitAudioContext;
    if(!Audio)throw new Error("Spatial audio is unavailable in this browser.");
    context=new Audio();
    master=context.createGain();
    master.gain.value=0;
    compressor=context.createDynamicsCompressor();
    compressor.threshold.value=-13;
    compressor.ratio.value=5;
    master.connect(compressor).connect(context.destination);
    buses=Object.fromEntries(Object.keys(level).map(key=>{
      const bus=context.createGain();bus.connect(master);return [key,bus];
    }));
  }

  function fade(param,value,time=.075){
    param.cancelScheduledValues(context.currentTime);
    param.setTargetAtTime(value,context.currentTime,time);
  }
  function moveListener(){
    const {position,forward,up}=pose,listener=context.listener;
    if(listener.positionX){
      for(const [i,a] of ["X","Y","Z"].entries()){
        listener["position"+a].value=position[i];
        listener["forward"+a].value=forward[i];
        listener["up"+a].value=up[i];
      }
    }else{
      listener.setPosition(...position);listener.setOrientation(...forward,...up);
    }
  }

  function stopVoice(id){
    const voice=voices.get(id);
    if(!voice)return;
    voices.delete(id);
    fade(voice.gain.gain,0,.035);
    voice.source.stop(context.currentTime+.17);
  }

  function startVoice(entry,buffer){
    const {emitter,sound}=entry;
    const source=context.createBufferSource(),gain=context.createGain();
    source.buffer=buffer;source.loop=true;gain.gain.value=0;
    let pan;
    if(emitter.kind==="local"){
      pan=context.createPanner();
      pan.panningModel="HRTF";pan.distanceModel="inverse";pan.rolloffFactor=0;
    }else if(emitter.kind==="regional"&&context.createStereoPanner){
      pan=context.createStereoPanner();
    }
    source.connect(gain);
    if(pan){gain.connect(pan);pan.connect(buses[emitter.kind]);}
    else gain.connect(buses[emitter.kind]);
    source.onended=()=>{source.disconnect();gain.disconnect();pan?.disconnect();};
    const startOffset=(Array.from(emitter.id).reduce((n,char)=>(n*31+char.charCodeAt(0))>>>0,0)%1000)/1000;
    source.start(0,startOffset*buffer.duration);
    const voice={source,gain,pan,asset:sound.asset};
    voices.set(emitter.id,voice);
    return voice;
  }

  function updateVoice(voice,{emitter,strength}){
    fade(voice.gain.gain,strength*level[emitter.kind]);
    if(emitter.kind==="local"){
      const values=emitter.position;
      if(voice.pan.positionX){
        for(const [i,a] of ["X","Y","Z"].entries())voice.pan["position"+a].value=values[i];
      }else voice.pan.setPosition(...values);
    }else if(voice.pan){
      const [x,,z]=pose.position,dx=emitter.position[0]-x,dz=emitter.position[2]-z;
      const pan=(dx*-pose.forward[2]+dz*pose.forward[0])/Math.max(2,Math.hypot(dx,dz));
      fade(voice.pan.pan,Math.max(-.56,Math.min(.56,pan*.56)));
    }
  }

  function bufferFor(asset){
    const hit=buffers.get(asset);
    if(hit){buffers.delete(asset);buffers.set(asset,hit);}
    return hit?.audio;
  }

  function requestBuffer(asset){
    if(loading.size>=maxDecodes||loading.has(asset)||failed.has(asset))return;
    const controller=new AbortController();
    loading.set(asset,controller);
    fetch(asset,{signal:controller.signal}).then(response=>{
      if(!response.ok)throw new Error("Recording could not be loaded.");
      return response.arrayBuffer();
    }).then(data=>context.decodeAudioData(data)).then(decoded=>{
      if(controller.signal.aborted)return;
      const audio=loopBuffer(context,decoded);
      const bytes=audio.length*audio.numberOfChannels*4;
      while(buffers.size&&bufferBytes+bytes>maxBufferBytes){
        const [key,entry]=buffers.entries().next().value;
        bufferBytes-=entry.bytes;buffers.delete(key);
      }
      buffers.set(asset,{audio,bytes});bufferBytes+=bytes;
    }).catch(error=>{if(error.name!=="AbortError")failed.add(asset);})
      .finally(()=>{loading.delete(asset);schedule();});
  }

  function refresh(){
    scheduled=false;
    if(!enabled||context.state!=="running"||!pose)return;
    moveListener();
    fade(master.gain,mix.master);
    for(const [kind,bus] of Object.entries(buses))fade(bus.gain,mix[kind]);
    const audible=sources.filter(({emitter,sound})=>sound&&mix.master*mix[emitter.kind]>0)
      .map(entry=>({...entry,strength:attenuation(entry.emitter,pose.position).gain}))
      .filter(entry=>entry.strength>.0015);
    const distant=audible.filter(entry=>entry.emitter.kind!=="local");
    const immediate=audible.filter(entry=>entry.emitter.kind==="local")
      .sort((a,b)=>b.strength-a.strength).slice(0,maxLocalVoices);
    const active=new Map([...distant,...immediate].map(entry=>[entry.emitter.id,entry]));
    const desired=new Set([...active.values()].map(entry=>entry.sound.asset));
    for(const [asset,controller] of loading)if(!desired.has(asset))controller.abort();
    for(const [id,voice] of voices)if(active.get(id)?.sound.asset!==voice.asset)stopVoice(id);
    for(const entry of active.values()){
      let voice=voices.get(entry.emitter.id);
      if(!voice){
        const buffer=bufferFor(entry.sound.asset);
        if(!buffer){requestBuffer(entry.sound.asset);continue;}
        voice=startVoice(entry,buffer);
      }
      updateVoice(voice,entry);
    }
    report();
  }
  function schedule(){
    if(scheduled||!enabled)return;
    scheduled=true;setTimeout(refresh,45);
  }

  return {
    async start(){
      if(enabled||starting)return;
      starting=true;failed.clear();report();
      try{
        if(!context)prepare();
        await context.resume();
        enabled=context.state==="running";
        if(!enabled)throw new Error("Audio is paused by the browser. Click Enable sound to try again.");
      }catch(error){starting=false;report(error.message);return;}
      starting=false;
      report();
      refresh();
    },
    async pause(){
      if(!enabled)return;
      enabled=false;
      for(const controller of loading.values())controller.abort();
      report();
      await context.suspend().catch(()=>{master.gain.value=0;});
    },
    setScene(records,levels){sources=records;mix=levels;schedule();},
    setPose(next){pose=next;schedule();},
    enabled:()=>enabled,
  };
}
