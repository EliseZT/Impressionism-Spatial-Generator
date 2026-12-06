import data from "./hybrid-data.mjs";
import {analyzeCollage,clamp,radians,summarizeReference} from "./composition-analysis.mjs";
import {projections} from "./depth-mapping.mjs";
import {kinds,generatorNotes} from "./hybrid-generators.mjs";
import {featureMatrix,ruleDefinitions} from "./spatial-rules.mjs";
import {generateHybrid,initial,normalizeSettings} from "./hybrid-engine.mjs";
import {createRenderer,views} from "./hybrid-renderer.mjs";
import {defaultFinish,finishes,samplePaint} from "./collage-materials.mjs";

const $=id=>document.getElementById(id);
const copy=structuredClone;
const images=new Map();
const sampleCache=new WeakMap();
let paintedLayers=new Map();
const displayFeatures=[
  ["Composition axis","axis","°"],["Direction coherence","direction","%"],["Geometric proportion","proportion","×"],
  ["Footprint overlap","overlap","%"],["Layer or contour hierarchy","hierarchy","%"],["Repetition / rhythm","repetition","%"],
  ["Edge or footprint density","density","%"],["Density gradient","densityGradient","%"],["Centrality","centrality","%"],
  ["Fragmentation","fragmentation","%"],["Negative space / low activity","negativeSpace","%"],
  ["Diagonal direction","diagonal","%"],["Lightness contrast","contrast","%"],["Contour curvature","curvature","%"],
];
const globals=[
  ["planarInfluence","Planar influence"],["volumetricInfluence","Volumetric influence"],["collageInfluence","Collage influence"],
  ["referenceInfluence","Reference influence"],["complexity","Spatial complexity"],["randomness","Randomness"],
  ["coherence","Spatial coherence"],["span","World width"],
];
const stateName="inhabiting-perception.hybrid-grammar/v2";
let raw=copy(data.defaultCollage),analysis=analyzeCollage(raw,data),settings=initial(),activeModel;
let sourceName="Existing study collage",generator="Plane",ruleId="inclination",selected=null;
let activeView="Perspective",rendering,queued=false,variants=[];
const snapSettings={wireframe:false,grid:true,axes:false,"void-guides":true,section:.5,...defaultFinish};

function el(tag,content,classes){
  const node=document.createElement(tag);
  if(classes) node.className=classes;
  if(content!=null) node.textContent=content;
  return node;
}
function cm(number,unit="") {return number==null?"—":(unit==="%"?Math.round(number*100):number.toFixed(2))+unit;}
function announce(value){$("generation-status").textContent=value;}
function getImage(url,callback){
  if(!images.has(url)){
    const img=new Image();
    img.addEventListener("load",callback,{once:true});
    img.src=url;
    images.set(url,img);
  }
  return images.get(url);
}

function drawSource(){
  const c=$("collage-preview"),ctx=c.getContext("2d"),w=c.width,h=c.height;
  const paper=analysis.input.canvas,scale=Math.min((w-24)/paper.width,(h-18)/paper.height);
  const width=paper.width*scale,height=paper.height*scale;
  ctx.fillStyle="#eaf0e8";ctx.fillRect(0,0,w,h);
  ctx.save();ctx.translate((w-width)/2,(h-height)/2);
  ctx.fillStyle="#f5f6ef";ctx.fillRect(0,0,width,height);
  ctx.beginPath();ctx.rect(0,0,width,height);ctx.clip();
  for(const a of analysis.anchors){
    const img=getImage(a.fragment.thumb,drawSource),l=a.layer,p=l.transform,q=l.crop;
    const displayWidth=q.width*p.scaleX*scale,displayHeight=q.height*p.scaleY*scale;
    ctx.save();ctx.translate(p.centerX*scale,p.centerY*scale);ctx.rotate(radians(p.angleDegrees));
    ctx.globalAlpha=p.opacity;
    if(img.complete&&img.naturalWidth){
      const gx=img.naturalWidth/l.sourceDimensions.width,gy=img.naturalHeight/l.sourceDimensions.height;
      ctx.drawImage(img,q.x*gx,q.y*gy,q.width*gx,q.height*gy,-displayWidth/2,-displayHeight/2,displayWidth,displayHeight);
    } else {
      ctx.fillStyle="#a5b9aa";ctx.fillRect(-displayWidth/2,-displayHeight/2,displayWidth,displayHeight);
    }
    ctx.restore();
  }
  ctx.restore();
  syncPaintSources();
}

function syncPaintSources(){
  const samples=new Map();
  for(const {fragment,layer} of analysis.anchors){
    const img=images.get(fragment.thumb);
    if(!img?.complete||!img.naturalWidth) continue;
    if(!sampleCache.has(layer)) sampleCache.set(layer,samplePaint(img,layer));
    const sample=sampleCache.get(layer);
    if(sample) samples.set(layer.instanceId,sample);
  }
  paintedLayers=samples;
  const swatches=[...samples.values()].map(sample=>{
    const swatch=el("span",null,"paint-swatch");
    const colour="rgb("+sample.palette.join(",")+")";
    swatch.style.backgroundColor=colour;
    swatch.title=sample.fragmentId+" · "+colour;
    return swatch;
  });
  $("paint-swatches").replaceChildren(...swatches);
  rendering?.setPaint(paintedLayers,snapSettings.finish,snapSettings.brushStrength);
}

function applyFinish(){
  $("material-finish").value=snapSettings.finish;
  $("brush-strength").value=snapSettings.brushStrength;
  $("brush-value").value=Math.round(snapSettings.brushStrength*100)+"%";
  $("brush-control").hidden=snapSettings.finish!=="brushwork";
  rendering?.setPaint(paintedLayers,snapSettings.finish,snapSettings.brushStrength);
}

function drawnReference(){
  return analysis.candidates.find(item=>item.id===settings.focus)??analysis.candidates[0];
}
function drawDiagram(reference){
  const canvas=$("diagram"),ctx=canvas.getContext("2d"),w=canvas.width,h=canvas.height;
  ctx.fillStyle="#e8efe8";ctx.fillRect(0,0,w,h);
  if(!reference)return;
  const {aspect,paths,edgeCentroid}=reference.geometry;
  const width=Math.min(w-32,(h-24)*aspect),height=width/aspect;
  const x0=(w-width)/2,y0=(h-height)/2;
  ctx.fillStyle="#f2f5ee";ctx.fillRect(x0,y0,width,height);
  ctx.strokeStyle="#739081";ctx.lineWidth=1.35;
  for(const path of paths){
    ctx.beginPath();
    path.forEach(([x,y],i)=>ctx[i?"lineTo":"moveTo"](x0+x*width,y0+y*height));
    ctx.stroke();
  }
  const angle=radians(summarizeReference(reference).axis),length=Math.min(width,height)*.47;
  const x=x0+edgeCentroid[0]*width,y=y0+edgeCentroid[1]*height;
  ctx.strokeStyle="#245848";ctx.lineWidth=2.3;ctx.setLineDash([7,4]);ctx.beginPath();
  ctx.moveTo(x-Math.cos(angle)*length,y-Math.sin(angle)*length);
  ctx.lineTo(x+Math.cos(angle)*length,y+Math.sin(angle)*length);ctx.stroke();
  ctx.setLineDash([]);ctx.beginPath();ctx.arc(x,y,4,0,2*Math.PI);ctx.fillStyle="#245848";ctx.fill();
}

function table(headers,rows){
  const layout=el("div",null,"table-wrap"),t=el("table",null,"compact-table"),head=el("thead"),body=el("tbody"),tr=el("tr");
  for(const name of headers)tr.append(el("th",name));
  head.append(tr);
  for(const row of rows){
    const line=el("tr");
    for(const value of row)line.append(el("td",value));
    body.append(line);
  }
  t.append(head,body);layout.append(t);
  return layout;
}

function renderComposition(){
  const candidate=drawnReference(), reference=candidate?data.references[candidate.id]:null;
  $("source-badge").textContent=sourceName;
  $("collage-meta").textContent=analysis.anchors.length+" layers · "+analysis.input.canvas.width+" × "+analysis.input.canvas.height+" px";
  const img=$("reference-image");
  if(reference){img.src=reference.thumb;img.alt=reference.title+" by "+reference.artist;}
  else {img.removeAttribute("src");img.alt="No precomputed reference";}
  $("reference-title").textContent=reference?reference.title+" · "+reference.artist:"No precomputed reference";
  $("reference-score").textContent=candidate?(candidate.distance===null?"No recorded distance":
    cm(candidate.distance)+" mean recorded distance · "+candidate.distances.length+" layer score"+(candidate.distances.length===1?"":"s"))+
    " · "+candidate.id:"This collage has no matched artwork.";
  const ref=reference?summarizeReference(reference):null;
  $("feature-table").replaceChildren(table(["Measured or estimated feature","Collage","Shown reference"],
    displayFeatures.map(([name,key,unit])=>[name,cm(analysis.collage[key],unit),cm(ref?.[key],unit)])));
  drawSource();
  drawDiagram(reference);
}

function fillSources(){
  $("reference-focus").replaceChildren(new Option("Use per-layer assigned references",""));
  for(const item of analysis.candidates) $("reference-focus").add(new Option(
    item.id+" · "+data.references[item.id].title+(item.assigned?" · "+item.assigned+" assigned":""),item.id));
  $("reference-focus").value=settings.focus;
  renderComposition();
}

function slider(label,value,min,max,step,change,format=n=>n.toFixed(2)){
  const row=el("div",null,"control-line"), title=el("label",label),out=el("output",format(value));
  const input=el("input");
  Object.assign(input,{type:"range",min,max,step,value});
  input.setAttribute("aria-label",label);
  input.addEventListener("input",()=>{
    const n=input.valueAsNumber;
    out.value=format(n);
    change(n);
  });
  row.append(title,out,input);
  return row;
}

function number(label,value,min,max,step,change,disabled=false){
  const wrapper=el("label",label,"hybrid-field"),input=el("input");
  Object.assign(input,{type:"number",min,max,step,value:Math.round(value*1000)/1000,disabled});
  let previous=input.value;
  input.addEventListener("change",()=>{
    if(!Number.isFinite(input.valueAsNumber)){
      input.value=previous;return;
    }
    const next=clamp(input.valueAsNumber,Number(input.min),Number(input.max));
    input.value=next;
    previous=input.value;
    change(next);
  });
  wrapper.append(input);
  return wrapper;
}

function vectorEditors(label,values,min,max,step,change,disabled){
  const group=el("div");
  const fields=el("div",null,"triple");
  group.append(el("p",label,"group-caption"),fields);
  for(const [i,axis] of ["X","Y","Z"].entries()) fields.append(number(axis,values[i],min,max,step,
    value=>change(i,value),disabled));
  return group;
}

function showGenerators(){
  const menu=$("generator-list");
  menu.replaceChildren();
  for(const kind of kinds){
    const row=el("div"), check=el("input");
    check.type="checkbox";check.checked=settings.generators[kind].enabled;
    check.setAttribute("aria-label","Enable "+kind);
    check.addEventListener("change",()=>{settings.generators[kind].enabled=check.checked;invalidate();});
    const button=el("button",kind);
    button.type="button";button.setAttribute("aria-pressed",String(kind===generator));
    button.addEventListener("click",()=>{generator=kind;showGenerators();});
    row.append(check,button);
    menu.append(row);
  }
  const container=$("generator-controls"),g=settings.generators[generator];
  container.replaceChildren(el("p",generator+" parameters","config-title"),el("p",generatorNotes[generator],"config-note"));
  container.append(number("Count",g.count,1,generator==="Void"?4:24,1,n=>{g.count=Math.round(n);invalidate();}));
  container.append(vectorEditors("Dimensions (m)",g.dimensions,.06,14,.05,(i,n)=>{g.dimensions[i]=n;invalidate();}));
  container.append(vectorEditors("Position offset (m)",g.offset,-12,12,.05,(i,n)=>{g.offset[i]=n;invalidate();}));
  if(generator==="Void") container.append(number("Plan rotation (°)",g.rotation[1],-180,180,1,n=>{g.rotation[1]=n;invalidate();}));
  else {
    container.append(vectorEditors("Rotation (°)",g.rotation,-180,180,1,(i,n)=>{g.rotation[i]=n;invalidate();}));
    container.append(slider("Local density",g.density,0,1,.01,n=>{g.density=n;invalidate();}));
    if(["Curve","Surface"].includes(generator)) container.append(slider("Curvature",g.curvature,0,1,.01,n=>{g.curvature=n;invalidate();}));
  }
}

function showRules(){
  for(const [group,id] of [["Planar","planar-rules"],["Volumetric","volumetric-rules"]]){
    const parent=$(id);parent.replaceChildren();
    for(const definition of ruleDefinitions.filter(row=>row.group===group)){
      const row=el("div",null,"rule-row"),left=el("span"),check=el("input"),button=el("button",definition.label);
      const rule=settings.rules[definition.id];
      check.type="checkbox";check.checked=rule.enabled;
      check.setAttribute("aria-label","Enable "+definition.label);
      check.addEventListener("change",()=>{rule.enabled=check.checked;invalidate();});
      button.type="button";button.setAttribute("aria-pressed",String(definition.id===ruleId));
      button.addEventListener("click",()=>{ruleId=definition.id;showRules();});
      const weight=el("span",rule.weight.toFixed(2));weight.id="weight-"+definition.id;
      left.append(check,button);row.append(left,weight);
      parent.append(row);
    }
  }
  const def=ruleDefinitions.find(r=>r.id===ruleId),r=settings.rules[ruleId],wrap=$("rule-controls");
  const featurePicker=el("select"),featureLabel=el("label","Feature input","hybrid-field");
  for(const [label,key] of displayFeatures)featurePicker.add(new Option(label,key));
  featurePicker.value=r.feature;
  featurePicker.addEventListener("change",()=>{r.feature=featurePicker.value;invalidate();});
  featureLabel.append(featurePicker);
  wrap.replaceChildren(el("p",def.label,"config-title"),featureLabel);
  wrap.append(slider("Rule weight",r.weight,0,1,.01,n=>{
    r.weight=n;$("weight-"+ruleId).textContent=n.toFixed(2);invalidate();
  }));
  wrap.append(slider("Rule intensity",r.intensity,0,1,.01,n=>{r.intensity=n;invalidate();}));
  wrap.append(number("Rule priority",r.priority,0,120,1,n=>{r.priority=Math.round(n);invalidate();}));
  const span=el("div",null,"double");
  const lower=number("Range minimum",r.range[0],0,r.range[1],.05,n=>{
    r.range[0]=n;upper.querySelector("input").min=n;invalidate();
  });
  const upper=number("Range maximum",r.range[1],r.range[0],4,.05,n=>{
    r.range[1]=n;lower.querySelector("input").max=n;invalidate();
  });
  span.append(lower,upper);
  wrap.append(span,el("p","Applicable geometry","group-caption"));
  const filter=el("div",null,"rule-kinds");
  for(const kind of kinds){
    const label=el("label"),check=el("input");check.type="checkbox";check.checked=r.kinds.includes(kind);
    check.addEventListener("change",()=>{
      r.kinds=kinds.filter(value=>value===kind?check.checked:r.kinds.includes(value));
      invalidate();
    });
    label.append(check,document.createTextNode(kind));filter.append(label);
  }
  wrap.append(filter);
}

function showGlobals(){
  $("global-controls").replaceChildren(...globals.map(([key,label])=>{
    const world=key==="span";
    return slider(label,settings.globals[key],world ? 6 : 0,world ? 30 : 1,world ? .1 : .01,n=>{
      settings.globals[key]=n;
      invalidate(world);
    },n=>n.toFixed(2)+(world?" m":""));
  }));
  $("projection").value=settings.projection;
  $("seed").value=settings.seed;
}

function syncControls(){
  showGlobals();showGenerators();showRules();fillSources();
}

function elementLabel(node,index){
  return (index+1)+". "+(node.bridge?"Bridge":node.kind)+" · "+(node.source.fragmentId??"manual")+(node.locked?" · locked":"");
}

function showObjects(rebuildList=true){
  const options=$("object-selector");
  if(rebuildList){
    options.replaceChildren(new Option("Select an element",""));
    for(const [index,node] of activeModel.elements.entries()) options.add(new Option(elementLabel(node,index),node.id));
  }
  options.value=selected??"";
  const element=activeModel.elements.find(node=>node.id===selected);
  const form=$("object-values"),meta=$("object-source");
  form.replaceChildren();
  $("lock").disabled=!element;
  $("lock").textContent=element?.locked?"Unlock selected element":"Lock selected element";
  if(!element){meta.textContent="Select an object in the viewport or from the list.";return;}
  for(const [key,title,low,high,step] of [["position","Position (m)",-36,36,.05],
    ["rotation","Rotation (°)",-1440,1440,1],["scale","Dimensions (m)",.03,30,.05]]){
    form.append(vectorEditors(title,element[key],low,high,step,(i,n)=>{
      const update={position:[...element.position],rotation:[...element.rotation],scale:[...element.scale]};
      update[key][i]=n;
      setTransform(element.id,update);
    },element.locked));
  }
  const priority=element.trace.map(row=>ruleDefinitions.find(r=>r.id===row.id)?.label??row.id);
  meta.textContent=element.frame+" · "+(element.source.fragmentId??"No source fragment")+
    (element.source.referenceId?" · "+element.source.referenceId:"")+" · "+(priority.join(", ")||"No weighted rules");
}

function metrics(){
  const m=activeModel.summary;
  $("model-metrics").replaceChildren(...[
    m.count+" elements",m.voids+" void constraints",m.bridges+" cross-level links",cm(m.top," m")+" highest point",
    m.rules.length+" active rule effects",
  ].map(s=>el("strong",s)));
}

function generate(fit=false){
  queued=false;
  activeModel=generateHybrid(analysis,data,settings);
  if(!activeModel.elements.some(e=>e.id===selected)) selected=null;
  rendering?.render(activeModel,selected,snapSettings["void-guides"]);
  if(fit) rendering?.fit(settings.globals.span);
  metrics();
  showObjects();
}

let refit=false;
function invalidate(fit=false){
  refit=refit||fit;
  if(queued)return;
  queued=true;
  requestAnimationFrame(()=>{
    const fit=refit;
    refit=false;
    if(queued)generate(fit);
  });
}

function choose(id){
  selected=id||null;
  rendering?.attach(selected);
  showObjects(false);
}

function setTransform(id,value){
  if(Object.hasOwn(settings.locks,id)) return;
  settings.edits[id]=value;
  generate();
  const adjusted=activeModel.adjustments.find(row=>row.id===id);
  announce(adjusted?"The vertical void took priority over that edit.":"Object transform recorded.");
}

function saveBlob(name,content){
  const url=URL.createObjectURL(new Blob([JSON.stringify(content,null,2)+"\n"],{type:"application/json"}));
  download(name,url);setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function download(name,url){
  const anchor=el("a");
  anchor.href=url;anchor.download=name;document.body.append(anchor);anchor.click();anchor.remove();
}

function bundle(schema){
  if(queued)generate();
  return {schema,sourceName,collage:raw,settings,review:{view:activeView,...snapSettings},geometry:activeModel,
    materials:{finish:snapSettings.finish,brushStrength:snapSettings.brushStrength,
      method:"Alpha-weighted crop palette with a crop-local chromatic detail and bump tile",
      layers:[...paintedLayers].map(([layerId,{fragmentId,palette,patchNormalized,gain}])=>
        ({layerId,fragmentId,paletteRGB:palette,patchNormalizedXYWH:patchNormalized,detailGain:gain}))},
    featureEvidence:{collage:analysis.collage,matchedCandidates:analysis.candidates,pairOverlap:analysis.pairs},
    handoff:{coordinateSystem:activeModel.coordinateSystem,phase:"06",next:"07",executed:false}};
}

function clearVariants(){variants=[];$("variant-list").replaceChildren();}
function makeVariants(){
  if(!rendering)return;
  if(queued)generate();
  const saved=copy(settings);
  const studies=[
    {title:"Seed variation",projection:saved.projection,planar:1,volumetric:1},
    {title:"Plan-led",projection:"Plan",planar:1.15,volumetric:.55},
    {title:"Elevation-led",projection:"Elevation",planar:.55,volumetric:1.15},
  ];
  variants=studies.map((study,i)=>{
    const config={...copy(saved),seed:(saved.seed+(i+1)*97)%1000000,projection:study.projection};
    config.globals.planarInfluence=clamp(config.globals.planarInfluence*study.planar);
    config.globals.volumetricInfluence=clamp(config.globals.volumetricInfluence*study.volumetric);
    const geometry=generateHybrid(analysis,data,config);
    return {title:study.title,config,geometry,preview:rendering.preview(geometry,settings.globals.span,snapSettings["void-guides"])};
  });
  const menu=$("variant-list");
  menu.replaceChildren();
  for(const [index,proposal] of variants.entries()){
    const article=el("article",null,"variant"),img=el("img"),button=el("button","Use variation "+(index+1));
    img.src=proposal.preview;img.alt="Generated geometry for seed "+proposal.config.seed;
    button.type="button";
    button.addEventListener("click",()=>{
      settings=copy(proposal.config);
      syncControls();generate(true);
      announce("Loaded variation "+(index+1)+" · seed "+settings.seed+".");
    });
    const {summary}=proposal.geometry;
    article.append(img,el("p",proposal.title+" · seed "+proposal.config.seed+" · "+summary.count+" elements · "+cm(summary.top," m")),button);
    menu.append(article);
  }
  announce("Three variants use the same collage and locks. The plan-led and elevation-led studies vary the projection and relative influences.");
}

const legacyFamilies={
  lattice:["Line","Plane","Void"],fins:["Plane","Void"],plates:["Plane","Volume","Void"],
  ribbon:["Curve","Surface","Void"],vault:["Curve","Surface","Line","Void"],
  field:["Point","Volume","Void"],hybrid:kinds,
};
function load(input,name){
  if(input.schema==="inhabiting-perception.collage/v1"){
    const parsed=analyzeCollage(input,data);
    raw=input;analysis=parsed;settings=initial();sourceName=name;
  } else if([stateName,"inhabiting-perception.phase07-handoff/v1"].includes(input.schema)){
    const parsed=analyzeCollage(input.collage,data);
    raw=input.collage;analysis=parsed;settings=normalizeSettings(input.settings,analysis);
    sourceName=String(input.sourceName??name).slice(0,130);
    const finish=input.review?.finish??input.materials?.finish;
    const strength=input.review?.brushStrength??input.materials?.brushStrength;
    snapSettings.finish=finishes.some(([key])=>key===finish)?finish:defaultFinish.finish;
    snapSettings.brushStrength=Number.isFinite(strength)?clamp(strength):defaultFinish.brushStrength;
    applyFinish();
    if(views.includes(input.review?.view)){$("camera-view").value=input.review.view;setView();}
    for(const key of ["wireframe","grid","axes","void-guides"])if(typeof input.review?.[key]==="boolean"){
      snapSettings[key]=input.review[key];$(key).checked=snapSettings[key];
    }
    if(Number.isFinite(input.review?.section)){
      snapSettings.section=clamp(input.review.section,-12,12);
      $("section-value").value=snapSettings.section;
    }
    applyViewSettings();
  } else if(input.schema==="spatial-grammar-lab/v1"){
    settings=initial();
    settings.seed=normalizeSettings({seed:input.params?.seed},analysis).seed;
    const choices=legacyFamilies[input.generator]??kinds;
    for(const kind of kinds)settings.generators[kind].enabled=choices.includes(kind);
    if(Number.isFinite(input.params?.curvature)){
      settings.generators.Curve.curvature=clamp(input.params.curvature);
      settings.generators.Surface.curvature=clamp(input.params.curvature);
    }
  } else throw new Error("Choose a Collage Studio export or Spatial Grammar settings JSON.");
  selected=null;clearVariants();syncControls();generate(true);
  announce(input.schema==="spatial-grammar-lab/v1"?"Legacy generator, seed and curvature mapped to the new families.":"Loaded "+name+".");
}

function setView(){
  activeView=$("camera-view").value;
  $("section-control").hidden=activeView!=="Section";
  $("view-hint").textContent=["Perspective","Orthographic"].includes(activeView)?"Orbit · Pan · Zoom":"Pan · Zoom";
  rendering?.setView(activeView);
}
function applyViewSettings(){
  rendering?.setWire(snapSettings.wireframe);rendering?.setGrid(snapSettings.grid);
  rendering?.setAxes(snapSettings.axes);rendering?.setSection(snapSettings.section);
}

for(const v of views) $("camera-view").add(new Option(v,v));
for(const value of projections) $("projection").add(new Option(value,value));
for(const [key,label] of finishes) $("material-finish").add(new Option(label,key));
$("material-finish").addEventListener("change",()=>{
  snapSettings.finish=$("material-finish").value;
  applyFinish();
});
$("brush-strength").addEventListener("input",()=>{
  snapSettings.brushStrength=$("brush-strength").valueAsNumber;
  applyFinish();
});
$("projection").addEventListener("change",()=>{settings.projection=$("projection").value;invalidate();});
$("reference-focus").addEventListener("change",()=>{settings.focus=$("reference-focus").value;renderComposition();invalidate();});
$("object-selector").addEventListener("change",()=>choose($("object-selector").value));
$("camera-view").addEventListener("change",setView);
for(const button of document.querySelectorAll("[data-transform]")) button.addEventListener("click",()=>{
  for(const node of document.querySelectorAll("[data-transform]")) node.setAttribute("aria-pressed",String(node===button));
  rendering?.setMode(button.dataset.transform);
});
for(const key of ["grid","axes","wireframe","void-guides"])$(key).addEventListener("change",()=>{
  snapSettings[key]=$(key).checked;
  applyViewSettings();
  if(key==="void-guides")invalidate();
});
$("section-value").addEventListener("input",()=>{
  snapSettings.section=Number($("section-value").value);
  rendering?.setSection(snapSettings.section);
});
$("seed").addEventListener("change",()=>{
  settings.seed=Number.isFinite($("seed").valueAsNumber)?Math.round(clamp($("seed").valueAsNumber,0,999999)):614;
  $("seed").value=settings.seed;
  invalidate();
});
$("generate").addEventListener("click",()=>{generate();announce("Generated with seed "+settings.seed+".");});
$("regenerate").addEventListener("click",()=>{
  settings.seed=(settings.seed+1)%1000000;$("seed").value=settings.seed;
  generate();announce("Regenerated with seed "+settings.seed+". Existing locks were retained.");
});
$("variations").addEventListener("click",makeVariants);
$("reset").addEventListener("click",()=>{
  settings=initial();selected=null;clearVariants();syncControls();generate(true);
  announce("Parameters reset for the current collage.");
});
$("lock").addEventListener("click",()=>{
  const object=activeModel.elements.find(e=>e.id===selected);
  if(!object) return;
  if(Object.hasOwn(settings.locks,selected)){
    settings.edits[selected]={position:[...object.position],rotation:[...object.rotation],scale:[...object.scale]};
    delete settings.locks[selected];announce("Element unlocked. Its current transform was retained.");
  }else{
    settings.locks[selected]=copy(object);announce("Element locked for the next generation.");
  }
  generate();
});
$("save-project").addEventListener("click",()=>{
  saveBlob("spatial-grammar-configuration.json",bundle(stateName));announce("Configuration exported.");
});
$("handoff").addEventListener("click",()=>{
  saveBlob("phase-07-spatial-input.json",bundle("inhabiting-perception.phase07-handoff/v1"));
  announce("Phase 07 input exported. The controlled comparison has not been started.");
});
$("save-png").addEventListener("click",()=>{
  if(rendering) download("hybrid-spatial-grammar.png",rendering.capture());
});
$("import-project").addEventListener("click",()=>$("project-file").click());
$("project-file").addEventListener("change",async event=>{
  const file=event.target.files[0];
  if(!file)return;
  try{
    if(file.size>4*1024*1024) throw new Error("Choose a JSON file smaller than 4 MB.");
    load(JSON.parse(await file.text()),file.name);
  }catch(error){announce(error.message);}
  finally{event.target.value="";}
});
$("mapping-matrix").append(table(["Composition feature","Planar grammar","Volumetric grammar","Adjustable rules"],
  featureMatrix.map(([a,b,c,ids])=>[a,b,c,ids.map(id=>ruleDefinitions.find(x=>x.id===id).label).join(" · ")])));

try{rendering=createRenderer($("hybrid-view"),{onSelect:choose,onTransform:setTransform});}
catch(error){
  console.error(error);$("hybrid-view").append(el("p","The 3D viewport requires WebGL 2."));
  $("save-png").disabled=$("variations").disabled=true;
}
applyFinish();syncControls();generate(true);
