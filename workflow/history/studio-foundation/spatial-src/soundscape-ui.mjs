import {createSoundMixer} from "./soundscape-mixer.mjs";
import {attenuation,defaultMix,selectedSound,soundscape,sourceCatalog} from "./soundscape-model.mjs";

const typeNames={global:"Global",regional:"Regional",local:"Local"};
const fill=(node,rows)=>node.replaceChildren(...rows.map(([value,label])=>new Option(label,value)));
const percent=value=>Math.round(value*100)+"%";
const categoryName=value=>value.replaceAll("_"," ");

export function attachSoundscape(panel,rows,locate){
  const $=id=>panel.querySelector("#sound-"+id);
  const switcher=$("toggle"),status=$("status"),source=$("source"),recording=$("recording"),meter=$("gain");
  const credit=$("credits"),follow=$("locate"),catalog=sourceCatalog(rows);
  const overrides=new Map(),mix={...defaultMix};
  let sources=[],pose,lastMeter=-Infinity;
  const mixer=createSoundMixer(({enabled,starting,playing,failed,message})=>{
    switcher.disabled=starting||!catalog.size;
    const label=enabled?"Pause sound":"Enable sound";
    if(switcher.textContent!==label)switcher.textContent=label;
    const info=message??(starting?"Starting sound…":!enabled?"Sound paused. Select Enable sound to listen."
      :failed?playing+" playing · "+failed+" recording"+(failed===1?"":"s")+" unavailable."
      :playing?playing+" active sound "+(playing===1?"source.":"sources."):"Sound on · no audible sources at this position.");
    if(status.textContent!==info)status.textContent=info;
  });
  switcher.disabled=!catalog.size;
  if(!catalog.size)status.textContent="No screened sound recordings are available.";
  const archive=[...catalog.values()].sort((a,b)=>a.category.localeCompare(b.category)||a.title.localeCompare(b.title));

  function current(){return sources.find(row=>row.id===source.value);}
  function pick(emitter){return selectedSound(emitter,overrides,catalog);}
  function apply(){
    mixer.setScene(sources.map(emitter=>({emitter,sound:pick(emitter)})),mix);
  }
  function updateMeter(){
    const emitter=current();
    if(!pose||!emitter)return;
    const {gain,distance}=attenuation(emitter,pose.position);
    meter.value=pick(emitter)?(distance==null?"Scene-wide":distance.toFixed(1)+" m")+" · "+percent(gain)+" distance gain":"Muted";
    $("meter").value=pick(emitter)?gain:0;
  }
  function updateSelection(){
    const emitter=current();
    follow.disabled=!emitter?.elementId;
    if(!emitter)return;
    fill(recording,[
      ["",emitter.defaultSound?"Default · "+emitter.defaultSound.title:"No default recording"],
      ["mute","Mute this emitter"],
      ...archive.map(item=>[item.id,categoryName(item.category)+" · "+item.title]),
    ]);
    recording.value=overrides.get(emitter.id)??"";
    const item=pick(emitter);
    credit.replaceChildren();
    if(item){
      credit.append(document.createTextNode(item.origin+" · "+(item.author||"Unknown creator")+
        (item.license?" · "+item.license:"")));
      if(item.source?.startsWith("https://")){
        const link=Object.assign(document.createElement("a"),{
          href:item.source,textContent:"Recording source",target:"_blank",rel:"noopener noreferrer",
        });
        credit.append(document.createTextNode(" · "),link);
      }
    }else credit.textContent="Select a recording from the screened archive to enable this emitter.";
    updateMeter();
  }

  for(const [key,value] of Object.entries(mix)){
    const input=$("mix-"+key),output=$("level-"+key);
    input.value=value;output.value=percent(value);
    input.addEventListener("input",()=>{
      mix[key]=input.valueAsNumber;
      output.value=percent(mix[key]);
      apply();
    });
  }
  switcher.addEventListener("click",()=>mixer.enabled()?mixer.pause():mixer.start());
  window.addEventListener("pagehide",()=>mixer.pause());
  source.addEventListener("change",updateSelection);
  recording.addEventListener("change",()=>{
    const emitter=current();
    if(!emitter)return;
    if(recording.value)overrides.set(emitter.id,recording.value);
    else overrides.delete(emitter.id);
    updateSelection();apply();
  });
  follow.addEventListener("click",()=>{if(current()?.elementId)locate(current().elementId);});

  return {
    setScene(collage,geometry,span){
      const id=source.value;
      sources=soundscape(collage,geometry,catalog,span);
      const layerIds=new Set(collage.layers.map(layer=>"local/"+layer.instanceId));
      for(const key of overrides.keys())if(key.startsWith("local/")&&!layerIds.has(key))overrides.delete(key);
      fill(source,sources.map(row=>[row.id,typeNames[row.kind]+" · "+row.label]));
      if(sources.some(row=>row.id===id))source.value=id;
      updateSelection();apply();
    },
    setPose(next){
      pose=next;mixer.setPose(pose);
      const now=performance.now();
      if(now-lastMeter<95)return;
      lastMeter=now;updateMeter();
    },
    selectLayer(id){
      const emitter=sources.find(row=>row.layerId===id);
      if(!emitter)return;
      source.value=emitter.id;updateSelection();
    },
    pause(){mixer.pause();},
    restore(saved){
      overrides.clear();
      for(const [key,value] of Object.entries(defaultMix)){
        mix[key]=Number.isFinite(saved?.mix?.[key])?Math.min(1,Math.max(0,saved.mix[key])):value;
        $("mix-"+key).value=mix[key];$("level-"+key).value=percent(mix[key]);
      }
      for(const {id,override} of saved?.emitters??[]){
        if(sources.some(source=>source.id===id)&&(override==="mute"||catalog.has(override)))overrides.set(id,override);
      }
      updateSelection();apply();
    },
    export(){
      return {mix:{...mix},requiresInteraction:true,
        attenuation:{global:"constant",regional:"horizontal smoothstep falloff",local:"three-dimensional inverse-square-style falloff with a smooth radius cutoff"},
        emitters:sources.map(emitter=>({...emitter,sound:pick(emitter),override:overrides.get(emitter.id)??null}))};
    },
  };
}
