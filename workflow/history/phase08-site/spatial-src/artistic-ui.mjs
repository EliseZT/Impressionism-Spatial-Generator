import {clamp,colourModes,environments,presets,readTreatment,resolvePaint,surfaceModes} from "./engine/painterly.mjs";

const fill=(select,options)=>select.replaceChildren(...options.map(([id,name])=>new Option(name,id)));
const percent=n=>Math.round(n*100)+"%";
const hex=values=>"#"+values.map(n=>Math.round(n).toString(16).padStart(2,"0")).join("");
const labels={pure:"Pure Composition",hybrid:"Hybrid Painting",impressionism:"Immersive Impressionism"};
const directions=[["auto","By component"],["source","Source direction"],["longitudinal","Longitudinal"],["crosswise","Crosswise"]];

export function attachArtistic(panel,onChange){
  const $=id=>panel.querySelector("#spatial-"+id);
  const fields=[],overrides={};
  let element=null,selection=null,treatment=readTreatment(),preset="hybrid",queued=0;
  let sources=new Map(),references=new Map();

  function schedule(){
    cancelAnimationFrame(queued);
    queued=requestAnimationFrame(()=>{queued=0;onChange({treatment,sources,references,overrides});});
  }
  function changed(){
    preset="custom";
    $("art-preset").value=preset;
    schedule();
  }
  function range(container,label,min,max,callback){
    const group=document.createElement("label"),out=document.createElement("output"),input=document.createElement("input");
    group.className="spatial-range";group.textContent=label;
    Object.assign(input,{type:"range",min,max,step:.01});
    input.setAttribute("aria-label",label);
    input.addEventListener("input",()=>{out.value=percent(input.valueAsNumber);callback(input.valueAsNumber);});
    group.append(out,input);container.append(group);
    return (value,disabled=false)=>{input.value=value;input.disabled=disabled;out.value=percent(value);};
  }
  for(const [id,key,items] of [["colours","colour",colourModes],["surface","surface",surfaceModes],["environment","environment",environments]]){
    fill($(id),items);
    $(id).addEventListener("change",()=>{treatment[key]=$(id).value;changed();refreshSelected();});
    fields.push(()=>{$(id).value=treatment[key];});
  }
  for(const [key,label,min] of [["balance","Constructivist colour balance",0],["contrast","Colour contrast",0],
    ["saturation","Colour saturation",0],["scale","Brushstroke scale",0],["impasto","Impasto strength",0],
    ["roughness","Surface roughness",.25],["particles","Particle density",0],["background","Background intensity",0]]){
    const target=["particles","background"].includes(key)?"environment-controls":"art-controls";
    const update=range($(target),label,min,1,n=>{treatment[key]=n;changed();});
    fields.push(()=>update(treatment[key]));
  }
  const group=document.createElement("label"),direction=document.createElement("select");
  group.className="field";group.textContent="Brushstroke direction";fill(direction,directions);group.append(direction);
  $("art-controls").append(group);
  direction.addEventListener("change",()=>{treatment.direction=direction.value;changed();});
  fields.push(()=>{direction.value=treatment.direction;});
  const brush=$("brush"),brushValue=$("brush-value");
  brush.addEventListener("input",()=>{treatment.strength=brush.valueAsNumber;brushValue.value=percent(treatment.strength);changed();});
  fields.push(()=>{brush.value=treatment.strength;brushValue.value=percent(treatment.strength);});

  fill($("art-preset"),[...Object.entries(labels),["custom","Custom"]]);
  $("art-preset").addEventListener("change",()=>{
    preset=$("art-preset").value;
    if(presets[preset])treatment={...presets[preset]};
    sync();schedule();
  });

  const overrideFields=[];
  function entry(){return overrides[selection]??(overrides[selection]={});}
  for(const [key,label,min] of [["strength","Element brushwork intensity",0],["scale","Element brushstroke scale",0],
    ["roughness","Element roughness",.25],["impasto","Element impasto",0]]){
    const update=range($("override-controls"),label,min,1,n=>{
      if(selection){entry()[key]=n;schedule();}
    });
    overrideFields.push((override,base)=>update(override?.[key]??base[key]));
  }
  $("manual-colour").addEventListener("change",()=>{
    if(!selection)return;
    if($("manual-colour").checked)entry().base=$("override-colour").value;
    else delete entry().base;
    refreshSelected();schedule();
  });
  $("override-colour").addEventListener("input",()=>{
    if(selection){entry().base=$("override-colour").value;schedule();}
  });
  $("material-lock").addEventListener("change",()=>{
    if(!selection)return;
    if($("material-lock").checked)entry().snapshot={...treatment};
    else delete entry().snapshot;
    refreshSelected();schedule();
  });
  $("material-reset").addEventListener("click",()=>{
    if(selection){delete overrides[selection];refreshSelected();schedule();}
  });

  function refreshSelected(){
    const panel=$("material-override");
    panel.hidden=!element;
    if(!element)return;
    const override=overrides[selection],base=override?.snapshot??treatment;
    const resolved=resolvePaint(element,base,override,sources,references);
    $("manual-colour").checked=!!override?.base;
    $("override-colour").disabled=!override?.base;
    $("override-colour").value=override?.base??hex(resolved.base);
    $("material-lock").checked=!!override?.snapshot;
    $("material-reset").disabled=!override;
    $("material-source").textContent=[element.source.fragmentId,element.source.referenceId,
      resolved.fallback?"Deterministic procedural fallback":Object.fromEntries(surfaceModes)[resolved.surface]].filter(Boolean).join(" · ");
    for(const sync of overrideFields)sync(override,base);
  }
  function sync(){
    $("art-preset").value=preset;
    for(const field of fields)field();
    refreshSelected();
  }
  sync();
  return {
    get value(){return treatment;},
    choose(next){element=next??null;selection=element?.id??null;refreshSelected();},
    useSources(next,matched){sources=next;references=matched;refreshSelected();schedule();},
    restore(saved,legacy){
      treatment=readTreatment(saved?.treatment,legacy);
      preset=presets[saved?.preset]?saved.preset:"custom";
      for(const id of Object.keys(overrides))delete overrides[id];
      for(const [id,patch] of Object.entries(saved?.overrides??{}).slice(0,240)){
        if(!patch||typeof patch!=="object"||id.length>255||["__proto__","prototype","constructor"].includes(id))continue;
        const target={};
        if(/^#[a-f\d]{6}$/i.test(patch.base))target.base=patch.base;
        for(const key of ["strength","scale","roughness","impasto"])if(Number.isFinite(patch[key]))target[key]=clamp(patch[key]);
        if(patch.snapshot&&typeof patch.snapshot==="object")target.snapshot=readTreatment(patch.snapshot);
        overrides[id]=target;
      }
      sync();schedule();
    },
    export(elements){
      return {treatment:{...treatment},preset,overrides:structuredClone(overrides),
        elements:elements.map(element=>{
          const override=overrides[element.id],data=resolvePaint(element,override?.snapshot??treatment,override,sources,references);
          return {id:element.id,fragmentId:element.source.fragmentId,referenceId:element.source.referenceId,
            baseRGB:data.base,surface:data.surface,fallback:data.fallback,evidence:data.brush??null};
        })};
    },
    schedule,
  };
}
