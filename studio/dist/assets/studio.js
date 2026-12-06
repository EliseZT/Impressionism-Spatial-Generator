import {Canvas,FabricImage,version} from "./vendor/fabric-6.9.0.mjs";
import {data,el,errorNotice,frame,image,label,link,media,options} from "./shared.js";
import {api} from "./fragment-editor.js";
import {attachFoundation} from "./studio-projects.js";
import {clamp,createCropEditor} from "./studio-crop.js";

frame();
const $=id=>document.getElementById(id);
const WIDTH=960,HEIGHT=680,BACKGROUND="#f8f7f1";
const artboard=$("artboard"), layerList=$("layer-list"), library=$("library-list");
const category=$("studio-category"), search=$("studio-search"), status=$("studio-status");
const rotation=$("layer-rotation"), scaleControl=$("layer-scale"), opacity=$("layer-opacity");
const referenceSelect=$("studio-reference"), audioSelect=$("studio-audio");
const spatialButton=$("generate-spatial"),spatialPanel=$("spatial-studio");
const canvas=new Canvas("collage-canvas",{
  width:WIDTH,height:HEIGHT,backgroundColor:BACKGROUND,selection:false,
  selectionKey:null,preserveObjectStacking:true,uniformScaling:true,uniScaleKey:null,renderOnAddRemove:false,
});
const states=new Map();
let fragments=[], available=new Map(), references=new Map(), recordings=new Map();
let inspectorObject=null;
let queue=Promise.resolve();
let studioReady=false,spatial=null,spatialBusy=false;
let foundation,restoring=false,spaceRestore=null,hasSpatial=false;

const selection=()=>canvas.getActiveObject();
const selectedState=()=>states.get(selection());
const rounded=(number,digits=5)=>Number(number.toFixed(digits));
const announce=text=>{status.textContent=text;};
const stillReady=()=>{canvas.requestRenderAll();renderSelection();renderLayers();};
function syncSpatialButton(){
  spatialButton.disabled=!studioReady||spatialBusy||canvas.getObjects().length===0;
}
function collageChanged(){
  syncSpatialButton();
  if(hasSpatial&&!restoring)spatial.markDirty(readReferenceLayers().filter(row=>row.visible));
  if(!restoring)foundation?.changed();
}

function readReferenceLayers(){
  return canvas.getObjects().map(object=>{
    const {instanceId,fragment,referenceId,visible}=states.get(object);
    return {layerId:instanceId,fragmentId:fragment.id,requestedReferenceId:referenceId,visible};
  });
}

function setCSSSize() {
  const width=artboard.clientWidth;
  if(width>0) {
    canvas.setDimensions({width:width+"px",height:(width*HEIGHT/WIDTH)+"px"},{cssOnly:true});
    canvas.calcOffset();
  }
}
new ResizeObserver(setCSSSize).observe(artboard);
setCSSSize();

function enqueue(callback) {
  queue=queue.then(callback).catch(()=>announce("The fragment could not be loaded. Try selecting it again."));
}

async function addFragment(fragment,preset,tile) {
  if(canvas.getObjects().length>=64)throw new Error("This project already has 64 layers.");
  tile??=await FabricImage.fromURL("/"+fragment.asset);
  const original={w:tile.width,h:tile.height};
  const count=canvas.getObjects().length;
  const nudge=(count%7)*12;
  const ratio=preset?.width?preset.width/original.w:Math.min(285/original.w,235/original.h,1.25);
  tile.set({
    originX:"center",originY:"center",
    left:preset?.x??WIDTH/2+nudge,top:preset?.y??HEIGHT/2+nudge,
    angle:preset?.angle??0,scaleX:ratio,scaleY:ratio,opacity:preset?.opacity??1,
    borderColor:"#3044cb",cornerColor:"#3349c7",cornerStrokeColor:"#fff",
    transparentCorners:false,cornerSize:11,touchCornerSize:23,padding:4,
    lockScalingFlip:true,minScaleLimit:.04,
  });
  tile.setControlsVisibility({ml:false,mr:false,mt:false,mb:false});
  states.set(tile,{
    instanceId:crypto.randomUUID(),fragment,original,
    referenceId:fragment.matches.weighted[0]?.id??null,audioId:fragment.audio[0]?.id??null,
    visible:true,locked:false,role:fragment.spatialRole??"",group:"",
  });
  canvas.add(tile);
  if(!restoring){
    canvas.setActiveObject(tile);stillReady();collageChanged();
  }
  return tile;
}

function renderLayers() {
  const objects=canvas.getObjects(), active=selection();
  const index=objects.indexOf(active);
  $("layer-front").disabled=index<0||index===objects.length-1;
  $("layer-back").disabled=index<=0;
  $("clear-canvas").disabled=objects.length===0;
  $("empty-canvas").hidden=objects.length>0;
  layerList.replaceChildren();
  for(const [position,object] of [...objects].reverse().entries()){
    const entry=states.get(object);
    const button=el("button","layer-button");
    button.type="button";
    button.dataset.layer=entry.instanceId;
    button.dataset.fragment=entry.fragment.id;
    button.setAttribute("aria-pressed",String(object===active));
    button.append(el("span","studio-meta",(entry.locked?"Locked · ":"")+(entry.visible?"":"Hidden · ")+(objects.length-position)),image(entry.fragment.asset,""),
      el("span","layer-name",entry.fragment.name??(label(entry.fragment.category)+" · "+entry.fragment.id)),
      el("span","studio-meta",Math.round(object.opacity*100)+"%"));
    button.addEventListener("click",()=>{
      canvas.setActiveObject(object);
      stillReady();
      layerList.querySelector('[data-layer="'+entry.instanceId+'"]')?.focus();
    });
    const row=el("li");
    row.append(button);
    layerList.append(row);
  }
}

function renderTransform() {
  const object=selection();
  if(!object) return;
  rotation.value=Math.round(object.angle);
  scaleControl.value=Math.round(object.scaleX*100);
  opacity.value=Math.round(object.opacity*100);
  $("opacity-value").value=opacity.value+"%";
}

function renderMatchDetails(entry) {
  const visual=$("reference-detail"), sound=$("sound-detail");
  visual.replaceChildren();
  sound.replaceChildren();
  const hit=entry.fragment.matches.weighted.find(item=>item.id===entry.referenceId);
  if(references.has(entry.referenceId)){
    const record=references.get(entry.referenceId);
    const pair=el("div","inspector-reference");
    const details=el("div");
    details.append(link(record.title,"/archive/?dataset=abstract&item="+entry.referenceId,"inline-link"),
      el("p","studio-meta",Number.isFinite(hit?.distance)?hit.distance.toFixed(3)+" distance"+
        (hit.eligible?"":" · Low coverage"):"Manual selection"));
    pair.append(image(record.asset,record.title),details);
    visual.append(pair);
  }
  const track=entry.fragment.audio.find(item=>item.id===entry.audioId);
  if(track){
    const record=recordings.get(track.id);
    sound.append(el("p","studio-meta",label(track.category)+" · "+(Number.isFinite(track.score)?track.score.toFixed(3)+" cosine · "+track.start.toFixed(1)+" s in source":track.method??"Manual selection")),
      media(track.clip,"Audition "+record.title));
  }else if(recordings.has(entry.audioId)){
    const record=recordings.get(entry.audioId);
    sound.append(el("p","studio-meta","Manual selection"),media(record.asset,"Audition "+record.title));
  }
}

function renderSelection() {
  const object=selection();
  const entry=states.get(object);
  $("open-crop").disabled=!entry||entry.locked;
  $("delete-layer").disabled=!entry;
  $("empty-inspector").hidden=!!entry;
  $("active-inspector").hidden=!entry;
  if(!entry) {
    inspectorObject=null;
    $("sound-detail").replaceChildren();
    return;
  }
  renderTransform();
  foundation?.selected();
  if(inspectorObject===object) return;
  inspectorObject=object;
  const fragment=entry.fragment;
  $("selected-name").textContent=fragment.name??(label(fragment.category)+" · "+fragment.title);
  $("selected-id").textContent=fragment.id;
  referenceSelect.replaceChildren(new Option("No reference",""));
  audioSelect.replaceChildren(new Option("No sound",""));
  for(const [index,hit] of fragment.matches.weighted.entries()) referenceSelect.add(
    new Option((index+1)+". "+references.get(hit.id)?.title,hit.id));
  for(const [index,track] of fragment.audio.entries()) audioSelect.add(
    new Option((index+1)+". "+label(track.category)+" · "+track.id,track.id));
  if(entry.referenceId&&references.has(entry.referenceId)&&![...referenceSelect.options].some(o=>o.value===entry.referenceId)){
    referenceSelect.add(new Option("Manual · "+references.get(entry.referenceId).title,entry.referenceId));
  }
  if(entry.audioId&&recordings.has(entry.audioId)&&![...audioSelect.options].some(o=>o.value===entry.audioId)){
    audioSelect.add(new Option("Manual · "+recordings.get(entry.audioId).title,entry.audioId));
  }
  referenceSelect.value=entry.referenceId??"";
  audioSelect.value=entry.audioId??"";
  $("studio-atlas-link").replaceChildren(...(fragment.origin?[]:[link("View fragment in Atlas","/atlas/?fragment="+fragment.id,"inline-link")]));
  renderMatchDetails(entry);
}

function removeSelected() {
  const object=selection();
  const entry=states.get(object);
  if(!entry) return;
  canvas.discardActiveObject();
  canvas.remove(object);
  states.delete(object);
  stillReady();
  collageChanged();
  announce("Removed "+entry.fragment.id+".");
}

function moveLayer(delta) {
  const object=selection();
  const objects=canvas.getObjects(), index=objects.indexOf(object);
  if(index<0 || index+delta<0 || index+delta>=objects.length) return;
  canvas.moveObjectTo(object,index+delta);
  stillReady();
  collageChanged();
  announce(delta>0?"Moved layer forward.":"Moved layer backward.");
}

function changeTransform(values,refreshLayers=false) {
  const object=selection();
  if(!object||states.get(object)?.locked){renderTransform();return;}
  object.set(values);
  object.setCoords();
  canvas.requestRenderAll();
  renderTransform();
  if(refreshLayers) renderLayers();
  collageChanged();
}

const crop=createCropEditor((object,rect)=>{
  // Keep retained pixels at their old scene positions when the crop center moves.
  const dx=(rect.x+rect.w/2-object.cropX-object.width/2)*object.scaleX;
  const dy=(rect.y+rect.h/2-object.cropY-object.height/2)*object.scaleY;
  const angle=object.angle*Math.PI/180;
  object.set({
    cropX:rect.x,cropY:rect.y,width:rect.w,height:rect.h,
    left:object.left+dx*Math.cos(angle)-dy*Math.sin(angle),
    top:object.top+dx*Math.sin(angle)+dy*Math.cos(angle),
  });
  object.setCoords();
  stillReady();
  collageChanged();
  announce("Crop applied.");
});

function readCollage() {
  const layers=canvas.getObjects().map((object,zIndex)=>{
    const {instanceId,fragment,original,referenceId,audioId,visible,locked,role,group}=states.get(object);
    const hit=fragment.matches.weighted.find(item=>item.id===referenceId);
    const track=fragment.audio.find(item=>item.id===audioId);
    const art=references.get(referenceId),sound=recordings.get(audioId);
    return {
      instanceId,fragmentId:fragment.id,paintingId:fragment.painting_id,category:fragment.category,
      sourceAsset:"/"+fragment.asset,sourceDimensions:{width:original.w,height:original.h},
      crop:{x:object.cropX,y:object.cropY,width:object.width,height:object.height,units:"source asset pixels"},
      transform:{centerX:rounded(object.left),centerY:rounded(object.top),angleDegrees:rounded(object.angle),
        scaleX:rounded(object.scaleX),scaleY:rounded(object.scaleY),opacity:rounded(object.opacity)},
      zIndex,visible,locked,group,spatialRole:role,fragmentVersion:fragment.version??1,
      compositionReference:art?{id:referenceId,title:art.title,artist:art.artist,asset:"/"+art.asset,distance:hit?.distance??null,
        rank:hit?fragment.matches.weighted.indexOf(hit)+1:null,method:hit?"feature-based":"manual",
        coverage:hit?.coverage??null,eligible:hit?.eligible??null}:null,
      audioRecommendation:sound?{id:audioId,title:sound.title,category:track?.category??sound.category,cosine:track?.score??null,
        rank:track?fragment.audio.indexOf(track)+1:null,clip:"/"+(track?.clip??sound.asset),sourceStartSeconds:track?.start??0,
        sourceStopSeconds:track?.stop??null,method:track?.method??(track?"category-filtered ImageBind":"manual")}:null,
    };
  });
  const fabric=canvas.toObject();
  for(const [index,object] of fabric.objects.entries()) object.src=layers[index].sourceAsset;
  return {schema:"inhabiting-perception.collage/v1",engine:{name:"Fabric.js",version},
    exportedAt:new Date().toISOString(),canvas:{width:WIDTH,height:HEIGHT,background:canvas.backgroundColor},
    stacking:"back to front",layers,fabric};
}

function download(serial,filename) {
  const url=URL.createObjectURL(new Blob([JSON.stringify(serial,null,2)+"\n"],{type:"application/json"}));
  const action=link("",url);
  action.download=filename;
  document.body.append(action);
  action.click();
  action.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function exportState(){download(readCollage(),"inhabiting-perception-collage.json");announce("Collage JSON exported.");}

for(const name of ["selection:created","selection:updated","selection:cleared"]) canvas.on(name,()=>{
  renderSelection();
  renderLayers();
});
for(const name of ["object:scaling","object:rotating","object:modified"]) canvas.on(name,renderTransform);
canvas.on("object:modified",collageChanged);
rotation.addEventListener("change",()=>{
  if(Number.isFinite(rotation.valueAsNumber)) changeTransform({angle:((rotation.valueAsNumber%360)+360)%360});
  else renderTransform();
});
scaleControl.addEventListener("change",()=>{
  if(!Number.isFinite(scaleControl.valueAsNumber)){renderTransform();return;}
  const value=clamp(scaleControl.valueAsNumber,5,600)/100;
  changeTransform({scaleX:value,scaleY:value});
});
opacity.addEventListener("input",()=>changeTransform({opacity:opacity.valueAsNumber/100},true));
referenceSelect.addEventListener("change",()=>{
  const entry=selectedState();
  if(!entry) return;
  entry.referenceId=referenceSelect.value||null;
  renderMatchDetails(entry);
  collageChanged();
});
audioSelect.addEventListener("change",()=>{
  const entry=selectedState();
  if(!entry) return;
  entry.audioId=audioSelect.value||null;
  renderMatchDetails(entry);
  collageChanged();
});
$("open-crop").addEventListener("click",()=>{
  const entry=selectedState();
  if(entry&&!entry.locked) crop.open(selection(),entry.fragment.asset,entry.original);
});
$("delete-layer").addEventListener("click",removeSelected);
$("layer-front").addEventListener("click",()=>moveLayer(1));
$("layer-back").addEventListener("click",()=>moveLayer(-1));
$("clear-canvas").addEventListener("click",()=>enqueue(()=>{
  canvas.discardActiveObject();
  canvas.remove(...canvas.getObjects());
  states.clear();
  stillReady();
  collageChanged();
  announce("Canvas cleared.");
}));
$("export-collage").addEventListener("click",()=>enqueue(exportState));
spatialButton.addEventListener("click",()=>{
  if(spatialBusy)return;
  spatialBusy=true;syncSpatialButton();
  enqueue(async ()=>{
    try{
      if(!canvas.getObjects().length)return;
      if(!spatial){
        announce("Loading the spatial engine…");
        const [{attachSpatial},expanded]=await Promise.all([
          import("./studio-spatial.js"),data("catalogue-reference-evidence"),
        ]);
        spatialPanel.hidden=false;
        spatial=attachSpatial(spatialPanel,[...recordings.values()],expanded);
        for(const row of available.values())if(row.origin)spatial.register(row);
      }
      const collage=readCollage();
      collage.layers=collage.layers.filter(layer=>layer.visible);
      collage.fabric=null;
      if(!collage.layers.length)throw new Error("Show at least one layer before generating 3D space.");
      if(spaceRestore)spatial.restore(collage,spaceRestore);
      else spatial.load(collage);
      spaceRestore=null;hasSpatial=true;
      spatialPanel.scrollIntoView({block:"start"});
      announce("Spatial generation complete.");
    }catch(error){
      if(!spatial)spatialPanel.hidden=true;
      $("spatial-status").textContent=error.message;
      announce(error.message);
    }finally{
      spatialBusy=false;
      syncSpatialButton();
    }
  });
});
artboard.addEventListener("keydown",event=>{
  const delta={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[event.key];
  const active=selection();
  if(!active) return;
  if(event.key==="Delete"||event.key==="Backspace"){
    event.preventDefault();
    removeSelected();
  }else if(delta){
    event.preventDefault();
    const step=event.shiftKey?10:1;
    changeTransform({left:active.left+delta[0]*step,top:active.top+delta[1]*step});
  }
});

function applyLayer(object,row) {
  const state=states.get(object),t=row.transform,c=row.crop;
  Object.assign(state,{instanceId:row.instanceId,referenceId:row.compositionReference?.id??null,
    audioId:row.audioRecommendation?.id??null,visible:row.visible!==false,locked:!!row.locked,
    role:row.spatialRole??"",group:row.group??""});
  object.set({left:t.centerX,top:t.centerY,scaleX:t.scaleX,scaleY:t.scaleY,angle:t.angleDegrees,
    opacity:t.opacity,cropX:c.x,cropY:c.y,width:c.width,height:c.height});
  applyFlags(object,state);
  object.setCoords();
}
function applyFlags(object,state) {
  object.set({visible:state.visible,lockMovementX:state.locked,lockMovementY:state.locked,
    lockScalingX:state.locked,lockScalingY:state.locked,lockRotation:state.locked,hasControls:!state.locked});
}
async function restore(collage,savedSpatial) {
  const order=[...collage.layers].sort((a,b)=>a.zIndex-b.zIndex);
  const missing=[...new Set(order.map(row=>row.fragmentId).filter(id=>!available.has(id)))];
  for(const record of await Promise.all(missing.map(id=>api("assets/"+encodeURIComponent(id))))) {
    available.set(record.id,record);
    spatial?.register(record);
  }
  const images=await Promise.all(order.map(row=>{
    const record=available.get(row.fragmentId);
    if(!record)throw new Error("Missing fragment "+row.fragmentId+".");
    return FabricImage.fromURL("/"+record.asset);
  }));
  restoring=true;
  try{
    canvas.discardActiveObject();canvas.remove(...canvas.getObjects());states.clear();
    canvas.backgroundColor=collage.canvas.background??BACKGROUND;
    for(const [i,row] of order.entries()){
      const object=await addFragment(available.get(row.fragmentId),null,images[i]);
      applyLayer(object,row);
    }
    canvas.discardActiveObject();
    spaceRestore=savedSpatial??null;hasSpatial=false;spatialPanel.hidden=true;
    spatial?.reset();
    inspectorObject=null;stillReady();collageChanged();
  }finally{restoring=false;}
}
async function replace(row) {
  const object=selection(),old=states.get(object);
  if(!old)return;
  const loaded=await FabricImage.fromURL("/"+row.asset);
  const order=canvas.getObjects().indexOf(object),width=object.width*object.scaleX;
  const visible=old.visible,locked=old.locked;
  restoring=true;
  try{
    canvas.remove(object);states.delete(object);
    const tile=await addFragment(row,{x:object.left,y:object.top,width,angle:object.angle,opacity:object.opacity},loaded);
    const next=states.get(tile);
    Object.assign(next,{instanceId:old.instanceId,visible,locked,role:old.role,group:old.group,
      referenceId:old.referenceId??next.referenceId,audioId:old.audioId??next.audioId});
    applyFlags(tile,next);
    canvas.moveObjectTo(tile,order);canvas.setActiveObject(tile);inspectorObject=null;stillReady();
  }finally{restoring=false;}
  collageChanged();
}
function snapshot(withPreview=true) {
  const collage=readCollage();
  const preview=withPreview?canvas.toDataURL({format:"webp",quality:.75,multiplier:.28}):null;
  return {collage,preview,spatial:hasSpatial?spatial.snapshot():spaceRestore};
}

foundation=attachFoundation({
  semantic:()=>fragments,find:id=>available.get(id),selected:selectedState,report:announce,
  register(row){
    available.set(row.id,row);spatial?.register(row);
    for(const state of states.values())if(state.fragment.id===row.id)state.fragment=row;
    inspectorObject=null;stillReady();
  },
  add(row,background=false,event){
    return new Promise((resolve,reject)=>{
      enqueue(async()=>{
        try{
          const rect=artboard.getBoundingClientRect();
          const preset=background?{width:WIDTH,x:WIDTH/2,y:HEIGHT/2}:event?
            {width:Math.min(285,235*(row.dimensions?.[0]??1)/(row.dimensions?.[1]??1)),
              x:(event.clientX-rect.left)*WIDTH/rect.width,y:(event.clientY-rect.top)*HEIGHT/rect.height}:null;
          const object=await addFragment(row,preset);
          if(background){canvas.sendObjectToBack(object);stillReady();collageChanged();}
          resolve(object);
        }catch(error){reject(error);}
      });
    });
  },replace,restore,snapshot,collage:readCollage,download,
  empty:()=>({schema:"inhabiting-perception.collage/v1",canvas:{width:WIDTH,height:HEIGHT,background:BACKGROUND},layers:[]}),
  setSelection(attr,value){
    const object=selection(),entry=states.get(object);
    if(!entry)return;
    entry[attr]=value;applyFlags(object,entry);stillReady();collageChanged();
  },
});

Promise.all([data("atlas"),data("abstract"),data("audio"),data("studio-starter"),data("impressionist")]).then(async ([atlas,art,audio,starter,paintings])=>{
  fragments=atlas;
  available=new Map(atlas.map(fragment=>[fragment.id,fragment]));
  references=new Map(art.map(row=>[row.id,row]));
  recordings=new Map(audio.map(row=>[row.id,row]));
  options(category,new Set(atlas.map(row=>row.category)));
  const requested=new URLSearchParams(location.search).get("fragment");
  if(requested&&available.has(requested)) await addFragment(available.get(requested));
  else {
    const initial=new Map();
    for(const entry of starter.layers) initial.set(entry.id,await addFragment(available.get(entry.id),entry));
    canvas.setActiveObject(initial.get(starter.selected));
  }
  await foundation.ready(paintings);
  stillReady();
  studioReady=true;
  syncSpatialButton();
  $("export-collage").disabled=false;
}).catch(error=>errorNotice(library,error));
