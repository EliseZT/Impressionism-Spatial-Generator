import * as THREE from "three";
import {OrbitControls} from "three/addons/controls/OrbitControls.js";
import {defaults,polygon,translate,validateCollage} from "./translation.mjs";
import starter from "./translation-starter.mjs";

const $=id=>document.getElementById(id);
const plan=$("plan"),ctx=plan.getContext("2d"),viewport=$("viewport");
const profiles=[
  ["planSpacing","Plan spacing",.42,1.25,.01,"×"],
  ["levelSpacing","Vertical spacing",.7,3.8,.05," m"],
  ["thickness","Deck thickness",.12,.6,.01," m"],
];
const images=new Map();
for(const [id,entry] of Object.entries(starter.thumbnails)){
  const img=new Image();
  img.onload=()=>drawPlan();
  img.src=entry.url;
  images.set(id,img);
}

const freshSettings=()=>({...defaults,overrides:Object.create(null)});
let settings=freshSettings();
let source=validateCollage(starter.collage),sourceName="Phase 07 study collage";
let selected=source.layers[2]?.instanceId, model, planPose, view;
let activeView="axon";

function text(tag,value,cls){
  const node=document.createElement(tag);
  if(cls) node.className=cls;
  node.textContent=value;
  return node;
}

function metres(value){return value.toFixed(2)+" m";}
function nickname(deck){return starter.thumbnails[deck.fragmentId]?.title||(deck.category.replaceAll("_"," ")||deck.fragmentId);}

for(const [key,label,min,max,step,suffix] of profiles){
  const row=text("div","","slider"), name=text("label",label), input=document.createElement("input"), out=text("output","");
  name.htmlFor="setting-"+key;
  input.id=name.htmlFor;
  Object.assign(input,{type:"range",min,max,step,value:settings[key]});
  input.addEventListener("input",()=>{settings[key]=Number(input.value);refresh();});
  out.id="output-"+key;
  out.value=settings[key].toFixed(2)+suffix;
  row.append(name,out,input);
  $("sliders").append(row);
}
for(const key of ["supports","transitions","projections"]) $(key).addEventListener("change",()=>{
  settings[key]=$(key).checked;refresh();
});
$("assignment").addEventListener("change",()=>{
  settings.assignment=$("assignment").value;
  refresh();
});

const level=$("level");
level.append(new Option("Follow elevation order","auto"));
for(let i=0;i<=6;i++) level.append(new Option("Level "+i,String(i)));
level.addEventListener("change",()=>{
  if(level.value==="auto") delete settings.overrides[selected];
  else settings.overrides[selected]=Number(level.value);
  refresh();
  $("level").focus();
});

function refresh(reframe=false){
  model=translate(source,settings);
  if(!model.decks.some(deck=>deck.id===selected)) selected=model.decks[0].id;
  for(const [key,,, , ,suffix] of profiles) {
    $("setting-"+key).value=settings[key];
    $("output-"+key).value=settings[key].toFixed(2)+suffix;
  }
  for(const key of ["supports","transitions","projections"]) $(key).checked=settings[key];
  $("assignment").value=settings.assignment;
  drawPlan();
  drawTables();
  view?.rebuild(reframe);
}

function choose(id,restoreFocus=false){
  selected=id;
  refresh();
  if(restoreFocus) $("decks").querySelector("button[aria-pressed=true]")?.focus();
}

function drawPlan(){
  if(!model) return;
  const pts=model.decks.flatMap(polygon);
  const x=Math.max(model.siteWidth/2,...pts.map(p=>Math.abs(p[0])))*1.13;
  const z=Math.max(model.siteDepth/2,...pts.map(p=>Math.abs(p[1])))*1.13;
  const width=plan.width,height=plan.height,scale=Math.min(width/(2*x),height/(2*z));
  planPose={width,height,scale};
  ctx.fillStyle="#e8eee7";ctx.fillRect(0,0,width,height);
  ctx.save();
  ctx.translate(width/2,height/2);
  for(let n=-Math.floor(x);n<=x;n++) {
    ctx.strokeStyle=n===0?"#a4b7ac":"#cfdcd2";
    ctx.beginPath();ctx.moveTo(n*scale,-height/2);ctx.lineTo(n*scale,height/2);ctx.stroke();
  }
  for(let n=-Math.floor(z);n<=z;n++) {
    ctx.strokeStyle=n===0?"#a4b7ac":"#cfdcd2";
    ctx.beginPath();ctx.moveTo(-width/2,n*scale);ctx.lineTo(width/2,n*scale);ctx.stroke();
  }
  ctx.setLineDash([5,4]);
  ctx.strokeStyle="#7f9588";
  ctx.strokeRect(-model.siteWidth*scale/2,-model.siteDepth*scale/2,model.siteWidth*scale,model.siteDepth*scale);
  ctx.setLineDash([]);
  const ordered=[...model.decks].sort((a,b)=>a.top-b.top||a.order-b.order);
  for(const deck of ordered){
    const w=deck.width*scale,h=deck.depth*scale;
    ctx.save();ctx.translate(deck.x*scale,deck.z*scale);ctx.rotate(deck.angle);
    ctx.fillStyle=deck.colour;ctx.globalAlpha=.20;
    ctx.fillRect(-w/2,-h/2,w,h);
    const tile=images.get(deck.fragmentId);
    if(tile?.complete&&tile.naturalWidth){
      const stamp=source.layers[deck.order];
      const xScale=tile.naturalWidth/stamp.sourceDimensions.width,yScale=tile.naturalHeight/stamp.sourceDimensions.height;
      ctx.globalAlpha=deck.opacity*.86;
      const q=deck.crop;
      ctx.drawImage(tile,q.x*xScale,q.y*yScale,q.width*xScale,q.height*yScale,-w/2,-h/2,w,h);
    }
    ctx.globalAlpha=1;
    ctx.lineWidth=deck.id===selected?3:1.5;
    ctx.strokeStyle=deck.id===selected?"#134f3a":deck.colour;
    ctx.strokeRect(-w/2,-h/2,w,h);
    ctx.restore();
  }
  for(const deck of ordered) {
    const x=deck.x*scale,z=deck.z*scale;
    ctx.fillStyle=deck.colour;
    ctx.beginPath();ctx.arc(x,z,11,0,Math.PI*2);ctx.fill();
    ctx.font="700 13px Segoe UI";ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillStyle="#fff";
    ctx.fillText(String(deck.order+1),x,z);
  }
  ctx.restore();
}

plan.addEventListener("click",event=>{
  if(!planPose) return;
  const rect=plan.getBoundingClientRect();
  const {width,height,scale}=planPose;
  const x=((event.clientX-rect.left)*width/rect.width-width/2)/scale;
  const z=((event.clientY-rect.top)*height/rect.height-height/2)/scale;
  const found=[...model.decks].sort((a,b)=>b.top-a.top||b.order-a.order).find(deck=>{
    const dx=x-deck.x,dz=z-deck.z,c=Math.cos(deck.angle),s=Math.sin(deck.angle);
    return Math.abs(dx*c+dz*s)<=deck.width/2&&Math.abs(-dx*s+dz*c)<=deck.depth/2;
  });
  if(found) choose(found.id);
});

function drawTables(){
  const body=$("decks"),current=model.decks.find(deck=>deck.id===selected);
  const tiers=new Set(model.decks.map(deck=>deck.level));
  body.replaceChildren();
  for(const deck of model.decks){
    const row=text("tr","",deck.id===selected?"is-selected":"");
    const cell=text("td",""),button=text("button","");
    button.type="button";
    button.setAttribute("aria-pressed",String(deck.id===selected));
    const swatch=text("span",deck.order+1,"chip");
    swatch.style.background=deck.colour;
    button.append(swatch,text("span",deck.fragmentId));
    button.addEventListener("click",()=>choose(deck.id,true));
    cell.append(button);
    row.append(cell,text("td",deck.level),text("td",metres(deck.top)),
      text("td",deck.width.toFixed(2)+" × "+metres(deck.depth)));
    body.append(row);
  }
  const number=id=>model.decks.find(deck=>deck.id===id).order+1;
  const vertical=model.stacks.filter(stack=>stack.relationship==="vertical overlap");
  const same=model.stacks.filter(stack=>stack.relationship==="same-level overlap");
  const relations=$("relations");
  relations.replaceChildren();
  if(!model.stacks.length) relations.append(text("p","No projected overlap at this plan spacing."));
  for(const pair of vertical) relations.append(text("p",
    "Deck "+number(pair.upper)+" above deck "+number(pair.lower)+" · "+metres(pair.clearGap)+" clear gap through "+pair.area.toFixed(2)+" m² of shared footprint."));
  for(const pair of same) relations.append(text("p",
    "Decks "+number(pair.lower)+" and "+number(pair.upper)+" overlap on the same level · "+pair.area.toFixed(2)+" m²."));
  for(const stair of model.stairs) relations.append(text("p","Stepped link "+number(stair.fromId)+" to "+number(stair.toId)+
    " · "+stair.steps+" treads · "+metres(stair.rise)+" rise."));
  if(settings.transitions&&!model.stairs.length&&tiers.size>1) relations.append(text("p","No stepped link fits the current gap and landing rules."));
  $("summary").textContent=model.decks.length+" decks · "+tiers.size+" levels · "+model.stairs.length+" stepped links";
  $("selected-name").textContent=(current.order+1)+". "+nickname(current);
  $("selected-metric").textContent="Level "+current.level+" · Top "+metres(current.top);
  level.value=Object.hasOwn(settings.overrides,selected)?String(settings.overrides[selected]):"auto";
}

function setupView(){
  const renderer=new THREE.WebGLRenderer({antialias:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=THREE.PCFShadowMap;
  viewport.append(renderer.domElement);
  const datums=text("div","","datum-overlay");
  datums.setAttribute("aria-hidden","true");
  viewport.append(datums);
  const scene=new THREE.Scene();
  scene.background=new THREE.Color("#e7ede6");
  scene.add(new THREE.HemisphereLight(0xffffff,0x87948c,2.2));
  const light=new THREE.DirectionalLight(0xfff8ea,2.0);
  light.position.set(-12,20,9);light.castShadow=true;
  light.shadow.mapSize.set(1536,1536);
  Object.assign(light.shadow.camera,{left:-25,right:25,top:25,bottom:-25,near:.1,far:80});
  light.shadow.normalBias=.024;
  scene.add(light);
  const ground=new THREE.Mesh(new THREE.PlaneGeometry(180,180),new THREE.MeshStandardMaterial({color:"#e0e8de",roughness:1}));
  ground.rotation.x=-Math.PI/2;ground.position.y=-.035;ground.receiveShadow=true;
  scene.add(ground);
  const grid=new THREE.GridHelper(64,64,"#829d90","#aabdb2");
  grid.position.y=-.025;grid.material.transparent=true;grid.material.opacity=.38;grid.material.depthWrite=false;
  scene.add(grid);
  const camera=new THREE.OrthographicCamera(-12,12,9,-9,.01,350);
  const orbit=new OrbitControls(camera,renderer.domElement);
  orbit.enableDamping=true;orbit.dampingFactor=.12;orbit.minZoom=.26;orbit.maxZoom=5;
  orbit.maxPolarAngle=Math.PI*.50;
  const palette=new Map();
  const postMaterial=new THREE.MeshStandardMaterial({color:"#d3dbd4",roughness:.8});
  const stairMaterial=new THREE.MeshStandardMaterial({color:"#b8cbbf",roughness:.82});
  const selectedOutline=new THREE.LineBasicMaterial({color:"#21463a"});
  const projection=new THREE.LineDashedMaterial({color:"#375f50",dashSize:.28,gapSize:.15});
  const siteOutline=new THREE.LineBasicMaterial({color:"#8da397",transparent:true,opacity:.65});
  let group=new THREE.Group(),request=false;
  scene.add(group);

  function annotate(){
    if(activeView!=="section"||!settings.projections||!model) {
      datums.replaceChildren();return;
    }
    const levels=[0,...new Set(model.decks.map(deck=>deck.top))].sort((a,b)=>a-b);
    const screenHeight=viewport.clientHeight;
    const basis=new THREE.Vector3(0,0,0);
    datums.replaceChildren();
    let previous=Infinity;
    for(const y of levels){
      basis.set(0,y,0).project(camera);
      const px=(1-basis.y)*screenHeight/2;
      if(px<12||px>screenHeight-10||previous-px<15) continue;
      const marker=text("span","","datum-mark");
      marker.style.top=px+"px";
      marker.append(text("span",metres(y)));
      datums.append(marker);
      previous=px;
    }
  }

  function frame(){
    if(request) return;
    request=true;
    requestAnimationFrame(()=>{
      request=false;
      orbit.update();
      renderer.render(scene,camera);
      annotate();
    });
  }

  function resize(){
    if(!model) return;
    const w=viewport.clientWidth,h=viewport.clientHeight;
    if(!w||!h) return;
    const spread=Math.max(model.siteWidth,model.siteDepth,
      ...model.decks.flatMap(deck=>[2*Math.abs(deck.x)+deck.width,2*Math.abs(deck.z)+deck.depth,deck.top*2.2]));
    const half=Math.max(spread*.52,spread*.62/(w/h));
    Object.assign(camera,{left:-half*w/h,right:half*w/h,top:half,bottom:-half});
    camera.updateProjectionMatrix();
    renderer.setSize(w,h,false);
    frame();
  }

  function setView(name) {
    const top=Math.max(...model.decks.map(deck=>deck.top));
    const y=top*.34, target=new THREE.Vector3(0,y,0);
    camera.zoom=name==="section"?1.46:name==="axon"?1.22:1;
    camera.up.set(0,1,0);
    if(name==="section") camera.position.set(0,y,30);
    else if(name==="top"){camera.position.set(0,y+35,.005);target.y=0;}
    else camera.position.set(17,15+y,19);
    orbit.enableRotate=name==="axon";
    $("view-guide").textContent=name==="axon"?"Drag to orbit · Scroll to zoom":"Scroll to zoom · Right-drag to pan";
    orbit.target.copy(target);
    orbit.update();
    resize();
  }

  function solid(geometry,material,x,y,z,angle=0){
    const mesh=new THREE.Mesh(geometry,material);
    mesh.position.set(x,y,z);
    mesh.rotation.y=angle;
    mesh.castShadow=true;mesh.receiveShadow=true;
    group.add(mesh);
    return mesh;
  }

  function line(points,material){
    const geometry=new THREE.BufferGeometry().setFromPoints(points.map(p=>new THREE.Vector3(...p)));
    const connector=new THREE.Line(geometry,material);
    connector.computeLineDistances();
    group.add(connector);
  }

  function rebuild(reframe){
    group.traverse(node=>node.geometry?.dispose());
    scene.remove(group);
    group=new THREE.Group();scene.add(group);
    const a=model.siteWidth/2,b=model.siteDepth/2;
    line([[-a,.006,-b],[a,.006,-b],[a,.006,b],[-a,.006,b],[-a,.006,-b]],siteOutline);
    for(const deck of model.decks) {
      if(!palette.has(deck.colour)) palette.set(deck.colour,new THREE.MeshStandardMaterial({color:deck.colour,roughness:.86}));
      const mesh=solid(new THREE.BoxGeometry(deck.width,deck.top-deck.bottom,deck.depth),palette.get(deck.colour),
        deck.x,(deck.top+deck.bottom)/2,deck.z,-deck.angle);
      if(deck.id===selected){
        mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry),selectedOutline));
        if(settings.projections&&deck.level>0) for(const [x,z] of polygon(deck)) line([[x,0,z],[x,deck.bottom,z]],projection);
      }
    }
    for(const p of model.supports) solid(new THREE.CylinderGeometry(.105,.105,p.height,10),postMaterial,p.x,p.height/2,p.z);
    for(const stair of model.stairs){
      for(let k=0;k<stair.steps;k++) {
        const progress=(k+.5)/stair.steps;
        const x=THREE.MathUtils.lerp(stair.from[0],stair.to[0],progress);
        const z=THREE.MathUtils.lerp(stair.from[2],stair.to[2],progress);
        const height=stair.rise/stair.steps+.08;
        const y=stair.from[1]+(k+1)*stair.rise/stair.steps-height/2;
        solid(new THREE.BoxGeometry(stair.run/stair.steps+.015,height,stair.width),stairMaterial,x,y,z,-stair.angle);
      }
    }
    if(reframe) setView(activeView);
    else resize();
    frame();
  }
  orbit.addEventListener("change",frame);
  new ResizeObserver(resize).observe(viewport);
  return {setView,rebuild};
}

for(const button of document.querySelectorAll("[data-view]")) button.addEventListener("click",()=>{
  activeView=button.dataset.view;
  document.querySelectorAll("[data-view]").forEach(other=>other.setAttribute("aria-pressed",String(other===button)));
  view?.setView(activeView);
});

function load(collage,name){
  source=validateCollage(collage);
  sourceName=name;
  settings=freshSettings();
  selected=source.layers[2]?.instanceId??source.layers[0].instanceId;
  refresh(true);
}
$("restore").addEventListener("click",()=>{load(starter.collage,"Phase 07 study collage");$("status").textContent="Study collage restored.";});
$("import").addEventListener("click",()=>$("upload").click());
$("upload").addEventListener("change",async event=>{
  const file=event.target.files[0];
  if(!file) return;
  try{
    if(file.size>1024*1024) throw new Error("Collage JSON must be under 1 MB.");
    load(JSON.parse(await file.text()),file.name);
    $("status").textContent="Imported "+file.name+".";
  }catch(error){$("status").textContent=error.message;}
  finally{event.target.value="";}
});
$("export").addEventListener("click",()=>{
  const file={
    schema:"inhabiting-perception.spatial-translation/v1",sourceName,units:"meters",source,
    verticalRules:{...settings},activeView,selectedLayerId:selected,geometry:model,
    interpretation:"Image x/y become world x/z. Height is assigned by order, position or a per-layer override. Links and supports are schematic.",
  };
  const url=URL.createObjectURL(new Blob([JSON.stringify(file,null,2)+"\n"],{type:"application/json"}));
  const anchor=document.createElement("a");
  anchor.href=url;anchor.download="spatial-translation.json";document.body.append(anchor);anchor.click();anchor.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  $("status").textContent="Translation JSON exported.";
});

refresh();
try{view=setupView();refresh(true);}catch(error){
  console.error(error);
  viewport.append(text("p","3D preview requires a browser with WebGL 2. The footprint and elevation controls remain available."));
}
