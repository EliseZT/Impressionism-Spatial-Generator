import evidence from "./engine/hybrid-data.mjs";
import {analyzeCollage} from "./engine/composition-analysis.mjs";
import {defaultFinish,finishes,samplePaint} from "./engine/collage-materials.mjs";
import {projections} from "./engine/depth-mapping.mjs";
import {generateHybrid,initial,normalizeSettings} from "./engine/hybrid-engine.mjs";
import {createRenderer} from "./engine/hybrid-renderer.mjs";
import {ruleDefinitions} from "./engine/spatial-rules.mjs";
import {checkPassage,navigationBounds,passageFor,walker} from "./navigation.mjs";

const bounded=(number,low,high)=>Math.max(low,Math.min(high,number));
const format=number=>number.toFixed(2);
const options=(node,rows)=>node.replaceChildren(...rows.map(([value,label])=>new Option(label,value)));
const labels=new Map(ruleDefinitions.map(rule=>[rule.id,rule.label]));
const transformFields=[
  ["position","Position (m)",-36,36,.05],
  ["rotation","Rotation (°)",-1440,1440,1],
  ["scale","Size (m)",.03,30,.05],
];
const controls=[
  ["planarInfluence","Planar influence",0,1,.01],
  ["volumetricInfluence","Vertical influence",0,1,.01],
  ["complexity","Complexity",0,1,.01],
  ["span","Site width (m)",6,30,.5],
  ["passageWidth","Clear passage (m)",1.2,4.5,.1],
];

export function attachSpatial(panel){
  const $=id=>panel.querySelector("#spatial-"+id);
  const status=$("status"),info=$("metrics"),object=$("object");
  const params=$("params"),objectValues=$("coordinates"),view=$("viewport");
  const imageCache=new Map();
  let settings=initial(),source,analysis,geometry,passage,world,selected,queued=0;
  let appearance={...defaultFinish},paint=new Map(),sampling=0,passageWidth=2.4,walking=false,dirty=false;
  const renderer=createRenderer(view,{onSelect:choose,onTransform:edit,allowFirstPerson:true});
  const canvas=view.querySelector("canvas");
  const nav=walker(canvas,renderer,({position})=>{
    $("position").textContent="X "+format(position[0])+" · Y "+format(position[1])+" · Z "+format(position[2])+" m";
  });

  function note(message){status.textContent=message;}
  function draw(){
    renderer.render(geometry,walking?null:selected,$("guides").checked);
  }
  function rebuild({fit=false}={}){
    const previous=selected;
    passage=passageFor(settings.globals.span,passageWidth);
    geometry=generateHybrid(analysis,evidence,settings,{extraVoids:[passage.zone],opacityShapes:true});
    world=navigationBounds(geometry,passage);
    const clear=checkPassage(passage,world);
    $("passage").textContent=clear
      ?format(passage.width)+" m wide · "+format(passage.headroom)+" m headroom · route clear"
      :"The passage intersects a geometry element.";
    $("walk").disabled=!clear;
    if(!clear&&walking) showOrbit();
    nav.update(passage,world);
    info.textContent=geometry.summary.count+" elements · "+format(geometry.summary.top)+" m high · "+
      geometry.summary.bridges+" cross-level links";
    options(object,[["","Select an element"],...geometry.elements.map((e,index)=>
      [e.id,(index+1)+". "+(e.bridge?"Cross-level link":e.kind)+" · "+e.source.fragmentId])]);
    choose(geometry.elements.some(e=>e.id===previous)?previous:null);
    draw();
    if(fit)renderer.fit(settings.globals.span);
  }
  function schedule(){
    if(!analysis)return;
    cancelAnimationFrame(queued);
    queued=requestAnimationFrame(()=>rebuild());
  }
  function choose(id){
    selected=id||null;
    object.value=selected??"";
    renderer.attach(walking?null:selected);
    objectValues.replaceChildren();
    const element=geometry?.elements.find(row=>row.id===selected);
    if(!element){$("object-source").textContent="";return;}
    const names=element.trace.map(rule=>labels.get(rule.id)??(rule.id==="circulation"?"Clear passage":rule.id));
    $("object-source").textContent=element.source.fragmentId+
      (element.source.referenceId?" · "+element.source.referenceId:"")+
      (names.length?" · "+[...new Set(names)].join(", "):"");
    for(const [key,title,min,max,step] of transformFields){
      const field=document.createElement("fieldset"),legend=document.createElement("legend");
      legend.textContent=title;field.append(legend);
      for(const [index,axis] of ["X","Y","Z"].entries()){
        const label=document.createElement("label"),input=document.createElement("input");
        label.textContent=axis;
        Object.assign(input,{type:"number",min,max,step,value:element[key][index].toFixed(2)});
        input.setAttribute("aria-label",title+" "+axis);
        input.addEventListener("change",()=>{
          if(!Number.isFinite(input.valueAsNumber)){input.value=element[key][index].toFixed(2);return;}
          const patch=Object.fromEntries(transformFields.map(([name])=>[name,[...element[name]]]));
          patch[key][index]=bounded(input.valueAsNumber,min,max);
          edit(element.id,patch);
        });
        label.append(input);field.append(label);
      }
      objectValues.append(field);
    }
  }
  function edit(id,patch){
    settings.edits[id]=patch;
    rebuild();
    if(geometry.adjustments.some(action=>action.id===id)){
      note("The selected transform was adjusted to keep a reserved space clear.");
    }else note("Object transform applied.");
  }

  function textureFor(url){
    if(!imageCache.has(url)){
      const img=new Image();
      img.src=url;
      imageCache.set(url,img.decode().then(()=>img).catch(()=>null));
    }
    return imageCache.get(url);
  }
  async function sample(next){
    const ticket=++sampling,anchors=next.anchors;
    const samples=await Promise.all(anchors.map(async ({fragment,layer})=>{
      const image=await textureFor(fragment.thumb);
      return image?[layer.instanceId,samplePaint(image,layer)]:null;
    }));
    if(ticket!==sampling)return;
    paint=new Map(samples.filter(sample=>sample?.[1]));
    applyFinish();
  }
  function applyFinish(){
    $("finish").value=appearance.finish;
    $("brush").value=appearance.brushStrength;
    $("brush-value").value=Math.round(appearance.brushStrength*100)+"%";
    $("brush-control").hidden=appearance.finish!=="brushwork";
    renderer.setPaint(paint,appearance.finish,appearance.brushStrength);
  }

  function load(collage){
    const next=analyzeCollage(collage,evidence);
    const layerIds=new Set(next.anchors.map(anchor=>anchor.layer.instanceId));
    const retained=[...layerIds].filter(id=>analysis?.anchors.some(anchor=>anchor.layer.instanceId===id));
    if(analysis&&retained.length!==layerIds.size) selected=null;
    settings=normalizeSettings(settings,next);
    settings.edits=Object.fromEntries(Object.entries(settings.edits).filter(([id])=>!id.startsWith("bridge/")));
    source=collage;analysis=next;dirty=false;
    paint=new Map([...paint].filter(([id])=>layerIds.has(id)));
    cancelAnimationFrame(queued);
    rebuild({fit:!walking});
    sample(next);
    note(next.anchors.length+" collage layers translated into spatial geometry.");
  }
  function markDirty(){
    dirty=true;
    note("Collage edited. Select Generate 3D space to update this composition.");
  }

  function showOrbit(){
    walking=false;nav.stop();
    $("orbit").setAttribute("aria-pressed","true");
    $("walk").setAttribute("aria-pressed","false");
    $("walk-controls").hidden=true;
    $("inspection").hidden=false;
    renderer.attach(selected);
  }
  function showWalk(){
    if(walking)return;
    walking=true;
    $("orbit").setAttribute("aria-pressed","false");
    $("walk").setAttribute("aria-pressed","true");
    $("walk-controls").hidden=false;
    $("inspection").hidden=true;
    nav.start(passage,world);
  }
  function exportScene(){
    cancelAnimationFrame(queued);
    rebuild();
    const pack={schema:"inhabiting-perception.spatial-studio/v1",collage:source,settings,geometry,appearance,
      navigation:{passageWidth,headroom:passage.headroom,start:passage.start,end:passage.end,
        verifiedGroundRoute:checkPassage(passage,world)},
      materials:[...paint].map(([layerId,row])=>({layerId,fragmentId:row.fragmentId,
        paletteRGB:row.palette,patchNormalizedXYWH:row.patchNormalized}))};
    const url=URL.createObjectURL(new Blob([JSON.stringify(pack,null,2)+"\n"],{type:"application/json"}));
    const link=Object.assign(document.createElement("a"),{href:url,download:"inhabiting-perception-space.json"});
    document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
    if(!dirty)note("Spatial scene exported.");
  }

  for(const [key,label,min,max,step] of controls){
    const group=document.createElement("label"),input=document.createElement("input"),output=document.createElement("output");
    group.textContent=label;group.className="spatial-range";
    input.setAttribute("aria-label",label);
    Object.assign(input,{type:"range",min,max,step,value:key==="passageWidth"?passageWidth:settings.globals[key]});
    output.value=format(input.valueAsNumber);
    input.addEventListener("input",()=>{
      const value=input.valueAsNumber;
      output.value=format(value);
      if(key==="passageWidth")passageWidth=value;
      else settings.globals[key]=value;
      schedule();
    });
    group.append(output,input);params.append(group);
  }
  options($("projection"),projections.map(value=>[value,value]));
  $("projection").value=settings.projection;
  $("projection").addEventListener("change",()=>{settings.projection=$("projection").value;schedule();});
  options($("finish"),finishes);
  $("finish").addEventListener("change",()=>{appearance.finish=$("finish").value;applyFinish();});
  $("brush").addEventListener("input",()=>{appearance.brushStrength=$("brush").valueAsNumber;applyFinish();});
  $("guides").addEventListener("change",draw);
  $("orbit").addEventListener("click",showOrbit);
  $("walk").addEventListener("click",showWalk);
  $("reset-walk").addEventListener("click",()=>{nav.reset();canvas.focus({preventScroll:true});});
  $("flight").addEventListener("change",()=>{nav.setFlight($("flight").checked);canvas.focus({preventScroll:true});});
  $("export").addEventListener("click",exportScene);
  object.addEventListener("change",()=>choose(object.value));
  for(const button of panel.querySelectorAll("[data-spatial-transform]")){
    button.addEventListener("click",()=>{
      for(const item of panel.querySelectorAll("[data-spatial-transform]")) item.setAttribute("aria-pressed",String(item===button));
      renderer.setMode(button.dataset.spatialTransform);
    });
  }
  for(const button of panel.querySelectorAll("[data-walk]")){
    button.addEventListener("pointerdown",event=>{
      event.preventDefault();
      canvas.focus({preventScroll:true});
      button.setPointerCapture(event.pointerId);
      nav.hold(button.dataset.walk,button.dataset.walk);
    });
    button.addEventListener("lostpointercapture",()=>nav.release(button.dataset.walk));
    button.addEventListener("click",event=>{
      if(event.detail!==0)return;
      nav.hold(button.dataset.walk,button.dataset.walk);
      setTimeout(()=>nav.release(button.dataset.walk),160);
    });
  }
  canvas.addEventListener("keydown",event=>{
    if(walking&&event.key==="Escape"){showOrbit();$("orbit").focus();}
  });
  applyFinish();
  return {load,markDirty};
}
