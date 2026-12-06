import {Canvas,FabricImage,version} from "./vendor/fabric-6.9.0.mjs";
import {data,el,errorNotice,frame,image,label,link,media,options} from "./shared.js";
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
  selectionKey:null,preserveObjectStacking:true,uniformScaling:true,uniScaleKey:null,
});
const states=new Map();
let fragments=[], available=new Map(), references=new Map(), recordings=new Map();
let inspectorObject=null;
let queue=Promise.resolve();
let studioReady=false,spatial=null,spatialBusy=false;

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
  spatial?.markDirty(readReferenceLayers());
}

function readReferenceLayers(){
  return canvas.getObjects().map(object=>{
    const {instanceId,fragment,referenceId}=states.get(object);
    return {layerId:instanceId,fragmentId:fragment.id,requestedReferenceId:referenceId};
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

async function addFragment(fragment,preset) {
  const tile=await FabricImage.fromURL("/"+fragment.asset);
  const original={w:tile.width,h:tile.height};
  const count=canvas.getObjects().length;
  const nudge=(count%7)*12;
  const ratio=preset?preset.width/original.w:Math.min(285/original.w,235/original.h,1.25);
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
  });
  canvas.add(tile);
  canvas.setActiveObject(tile);
  stillReady();
  collageChanged();
  return tile;
}

function showLibrary() {
  const query=search.value.trim().toLowerCase();
  const matches=fragments.filter(fragment=>(!category.value||fragment.category===category.value)&&
    (!query||[fragment.id,fragment.title,fragment.artist,fragment.category].join(" ").toLowerCase().includes(query)));
  $("library-count").textContent=matches.length+(matches.length===1?" fragment":" fragments");
  const entries=document.createDocumentFragment();
  for(const fragment of matches){
    const button=el("button","library-item");
    button.type="button";
    button.dataset.fragment=fragment.id;
    button.title=fragment.id+" · "+fragment.title;
    button.setAttribute("aria-label","Add "+label(fragment.category)+" fragment "+fragment.id);
    button.append(image(fragment.asset,""),el("span","",label(fragment.category)));
    button.addEventListener("click",()=>enqueue(async()=>{
      await addFragment(fragment);
      announce("Added "+fragment.id+".");
    }));
    entries.append(button);
  }
  library.replaceChildren(entries);
  if(!matches.length) library.append(el("p","studio-meta","No matching fragments."));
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
    button.append(el("span","studio-meta",objects.length-position),image(entry.fragment.asset,""),
      el("span","layer-name",label(entry.fragment.category)+" · "+entry.fragment.id),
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
  if(hit){
    const record=references.get(hit.id);
    const pair=el("div","inspector-reference");
    const details=el("div");
    details.append(link(record.title,"/archive/?dataset=abstract&item="+hit.id,"inline-link"),
      el("p","studio-meta",hit.distance.toFixed(3)+" distance"+
        (hit.eligible?"":" · Low coverage")));
    pair.append(image(record.asset,record.title),details);
    visual.append(pair);
  }
  const track=entry.fragment.audio.find(item=>item.id===entry.audioId);
  if(track){
    const record=recordings.get(track.id);
    sound.append(el("p","studio-meta",label(track.category)+" · "+track.score.toFixed(3)+" cosine · "+track.start.toFixed(1)+" s in source"),
      media(track.clip,"Audition "+record.title));
  }
}

function renderSelection() {
  const object=selection();
  const entry=states.get(object);
  $("open-crop").disabled=$("delete-layer").disabled=!entry;
  $("empty-inspector").hidden=!!entry;
  $("active-inspector").hidden=!entry;
  if(!entry) {
    inspectorObject=null;
    $("sound-detail").replaceChildren();
    return;
  }
  renderTransform();
  if(inspectorObject===object) return;
  inspectorObject=object;
  const fragment=entry.fragment;
  $("selected-name").textContent=label(fragment.category)+" · "+fragment.title;
  $("selected-id").textContent=fragment.id;
  referenceSelect.replaceChildren(new Option("No reference",""));
  audioSelect.replaceChildren(new Option("No sound",""));
  for(const [index,hit] of fragment.matches.weighted.entries()) referenceSelect.add(
    new Option((index+1)+". "+references.get(hit.id).title,hit.id));
  for(const [index,track] of fragment.audio.entries()) audioSelect.add(
    new Option((index+1)+". "+label(track.category)+" · "+track.id,track.id));
  referenceSelect.value=entry.referenceId??"";
  audioSelect.value=entry.audioId??"";
  $("studio-atlas-link").replaceChildren(link("View fragment in Atlas","/atlas/?fragment="+fragment.id,"inline-link"));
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
  if(!object) return;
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
    const {instanceId,fragment,original,referenceId,audioId}=states.get(object);
    const hit=fragment.matches.weighted.find(item=>item.id===referenceId);
    const track=fragment.audio.find(item=>item.id===audioId);
    const art=hit?references.get(hit.id):null;
    const sound=track?recordings.get(track.id):null;
    return {
      instanceId,fragmentId:fragment.id,paintingId:fragment.painting_id,category:fragment.category,
      sourceAsset:"/"+fragment.asset,sourceDimensions:{width:original.w,height:original.h},
      crop:{x:object.cropX,y:object.cropY,width:object.width,height:object.height,units:"source asset pixels"},
      transform:{centerX:rounded(object.left),centerY:rounded(object.top),angleDegrees:rounded(object.angle),
        scaleX:rounded(object.scaleX),scaleY:rounded(object.scaleY),opacity:rounded(object.opacity)},
      zIndex,
      compositionReference:hit?{id:hit.id,title:art.title,artist:art.artist,asset:"/"+art.asset,distance:hit.distance,
        rank:fragment.matches.weighted.indexOf(hit)+1,method:"feature-based",coverage:hit.coverage,eligible:hit.eligible}:null,
      audioRecommendation:track?{id:track.id,title:sound.title,category:track.category,cosine:track.score,
        rank:fragment.audio.indexOf(track)+1,clip:"/"+track.clip,sourceStartSeconds:track.start,
        sourceStopSeconds:track.stop,method:"category-filtered ImageBind"}:null,
    };
  });
  const fabric=canvas.toObject();
  for(const [index,object] of fabric.objects.entries()) object.src=layers[index].sourceAsset;
  return {schema:"inhabiting-perception.collage/v1",engine:{name:"Fabric.js",version},
    exportedAt:new Date().toISOString(),canvas:{width:WIDTH,height:HEIGHT,background:BACKGROUND},
    stacking:"back to front",layers,fabric};
}

function exportState() {
  const serial=readCollage();
  const url=URL.createObjectURL(new Blob([JSON.stringify(serial,null,2)+"\n"],{type:"application/json"}));
  const action=link("",url);
  action.download="inhabiting-perception-collage.json";
  document.body.append(action);
  action.click();
  action.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  announce("Collage JSON exported.");
}

search.addEventListener("input",showLibrary);
category.addEventListener("change",showLibrary);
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
  if(entry) crop.open(selection(),entry.fragment.asset,entry.original);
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
        const {attachSpatial}=await import("./studio-spatial.js");
        spatialPanel.hidden=false;
        spatial=attachSpatial(spatialPanel,[...recordings.values()]);
      }
      spatial.load(readCollage());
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

Promise.all([data("atlas"),data("abstract"),data("audio"),data("studio-starter")]).then(async ([atlas,art,audio,starter])=>{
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
  showLibrary();
  stillReady();
  studioReady=true;
  syncSpatialButton();
  $("export-collage").disabled=false;
}).catch(error=>errorNotice(library,error));
