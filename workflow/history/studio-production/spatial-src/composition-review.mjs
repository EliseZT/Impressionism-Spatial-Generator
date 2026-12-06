import {interpretations} from "./engine/constructivist.mjs";
import {integrateComposition} from "./engine/integrated-composition.mjs";
import {hierarchyWeights} from "./engine/collage-relations.mjs";
import {precedents,prototypes,translateDefaults} from "./engine/spatial-precedents.mjs";

const svgNS="http://www.w3.org/2000/svg";
const pct=value=>value==null?"—":Math.round(value*100)+"%";
const decimal=value=>value==null?"—":value.toFixed(3);
const degrees=value=>Math.round(value)+"°";
const roleColours={dominant:"#213365",counterweight:"#9e492e",secondary:"#53667a",accent:"#273333"};

function svg(parent,tag,attributes,text){
  const node=document.createElementNS(svgNS,tag);
  for(const [name,value] of Object.entries(attributes))node.setAttribute(name,value);
  if(text)node.textContent=text;
  parent.append(node);
  return node;
}

function plot(target,composition,layerNumbers,selectedId,asSource,showAxes=true){
  const {features,axes,nodes,links,voidRegion}=composition,aspect=features.canvas.aspect;
  const x=640,y=x*aspect;
  target.setAttribute("viewBox","0 0 "+x+" "+y);
  target.replaceChildren();
  svg(target,"rect",{width:x,height:y,fill:"#f6f4e9"});
  const point=([u,v])=>[u*x+x/2,v*x+y/2];
  if(!asSource&&showAxes){
    const [cx,cy]=point(axes.origin);
    for(const [name,style] of [["dominant","#3249a3"],["secondary","#a24f32"]]){
      const t=axes[name]*Math.PI/180,w=Math.cos(t)*x,h=Math.sin(t)*x;
      svg(target,"line",{x1:cx-w,y1:cy-h,x2:cx+w,y2:cy+h,stroke:style,"stroke-width":2.0,
        "stroke-opacity":.70,...(name==="secondary"?{"stroke-dasharray":"8 6"}:{})});
    }
    if(voidRegion){
      const [u,v]=point(voidRegion.center),[w,h]=voidRegion.size.map(n=>n*x);
      svg(target,"rect",{x:u-w/2,y:v-h/2,width:w,height:h,fill:"#f6f4e9",stroke:"#34685f","stroke-dasharray":"6 4","stroke-width":2});
      svg(target,"title",{},"Reserved negative space");
    }
    const byId=new Map(nodes.map(node=>[node.id,node]));
    for(const edge of links){
      const [x1,y1]=point(byId.get(edge.a).center),[x2,y2]=point(byId.get(edge.b).center);
      svg(target,"line",{x1,y1,x2,y2,stroke:edge.type==="intersection"?"#a8392a":"#60665a",
        "stroke-opacity":.72,"stroke-width":edge.type==="intersection"?3:1.5,"stroke-dasharray":"3 7"});
    }
  }
  const shapes=(asSource?features.elements:nodes).filter(node=>node.opacity>.02);
  for(const node of shapes){
    const [u,v]=point(node.center),[w,h]=node.size.map(n=>n*x);
    const fill=asSource?(node.paletteRGB?"rgb("+node.paletteRGB.join(",")+")":"#7a8c82"):roleColours[node.role];
    const group=svg(target,"g",{transform:"translate("+u+" "+v+") rotate("+(asSource?node.rotation:node.angle)+")"});
    const form=asSource?"rect":node.kind==="Point"?"ellipse":"rect";
    const attrs=form==="ellipse"?{rx:Math.min(15,w/2),ry:Math.min(11,h/2)}:
      {x:-w/2,y:-h/2,width:w,height:h,rx:node.kind==="Surface"&&!asSource?Math.min(12,h*.25):0};
    svg(group,form,{...attrs,fill,"fill-opacity":asSource?node.opacity*.84:.80,
      stroke:asSource?"#475749":node.role==="dominant"?"#162650":"#41473c","stroke-width":node.role==="dominant"?3:1.3});
    if(!asSource){
      const module=composition.modules?.find(item=>item.layerId===node.id);
      for(const trace of module?.geometry.slice(0,2)??[]){
        const dx=Math.max(...trace.points.map(p=>Math.abs(p[0])),.12),dy=Math.max(...trace.points.map(p=>Math.abs(p[1])),.12);
        svg(group,"polyline",{points:trace.points.map(p=>[p[0]/dx*w*.44,p[1]/dy*h*.40].join(",")).join(" "),
          fill:"none",stroke:"#fff8e7","stroke-width":1.5,opacity:.78});
      }
    }
    svg(group,"title",{},node.fragmentId+" · "+(asSource?"Source layer":node.role+" "+node.kind));
    const selected=node.id===selectedId;
    svg(target,"circle",{cx:u,cy:v,r:12,fill:selected?"#3249a3":"#fbf9ee",stroke:selected?"#fbf9ee":"#333","stroke-width":1.5});
    svg(target,"text",{x:u,y:v,"text-anchor":"middle","dominant-baseline":"central",
      fill:selected?"#fff":"#222","font-size":13,"font-weight":700},String(layerNumbers.get(node.id)));
  }
}

function labelRow(name,value){
  const wrap=document.createElement("div"),term=document.createElement("dt"),item=document.createElement("dd");
  term.textContent=name;item.textContent=value;wrap.append(term,item);return wrap;
}

export function createCompositionReview(panel,data,onApply){
  const $=id=>panel.querySelector("#composition-"+id);
  const picker=$("prototype"),apply=$("apply"),variantButtons=[...panel.querySelectorAll("[data-composition-variant]")];
  let analysis,preview,applied,palettes=new Map(),masks=new Map(),layerId="";
  let draft={...translateDefaults,variant:"balanced",weights:{...hierarchyWeights},modules:{}};
  let saved=structuredClone(draft);
  const select=(node,entries,value)=>{node.replaceChildren(...entries.map(([id,label])=>new Option(label,id)));node.value=value;};
  const meta=[
    ["position","Position fidelity"],["orientation","Orientation fidelity"],["overlap","Overlap influence"],
    ["hierarchy","Scale hierarchy strength"],["vertical","Vertical translation"],["depth","Spatial depth"],
    ["local","Local grammar preservation"],["integration","Global integration"],["prototypeInfluence","Reference prototype influence"],
    ["connection","Connection strength"],["void","Negative space"],["rotation","Progressive rotation"],["repetition","Repetition"],
    ["randomness","Controlled variation in details"],
  ];
  const weightNames={size:"Size influence",visible:"Visible area influence",layer:"Layer order influence",
    saliency:"Saliency influence",connectivity:"Connectivity influence",contrast:"Colour contrast influence"};
  const fields=[];
  function range(container,caption,read,write){
    const label=document.createElement("label"),output=document.createElement("output"),input=document.createElement("input");
    label.className="spatial-range";label.textContent=caption;
    Object.assign(input,{type:"range",min:"0",max:"1",step:".01"});
    input.setAttribute("aria-label",caption);
    input.addEventListener("input",()=>{output.value=pct(input.valueAsNumber);});
    input.addEventListener("change",()=>{write(input.valueAsNumber);show();});
    label.append(output,input);container.append(label);fields.push(()=>{input.value=read();output.value=pct(input.valueAsNumber);});
  }
  for(const [key,label] of meta)range($("design-controls"),label,()=>draft[key],v=>{draft[key]=v;});
  for(const [key,label] of Object.entries(weightNames))range($("weights"),label,()=>draft.weights[key],v=>{draft.weights[key]=v;});
  const precedentList=$("precedents");
  for(const record of precedents){
    const li=document.createElement("li"),a=document.createElement("a");
    Object.assign(a,{href:record.url,textContent:record.title,target:"_blank",rel:"noopener noreferrer"});
    li.append(a,document.createTextNode(" · "+record.rule));precedentList.append(li);
  }

  const referenceList=$("reference-list");
  const referenceNote=$("reference-note");
  let gallerySignature="";
  let liveReferences=null,liveSelection=null;
  const cards=new Map();
  const assignments=modules=>JSON.stringify(modules.map(({layerId,referenceId})=>[layerId,referenceId]));
  function showReferences(modules,layerNumbers){
    const signature=JSON.stringify(modules.map(({layerId,referenceId,fragmentId,matchOrigin})=>[layerId,referenceId,fragmentId,matchOrigin]));
    if(gallerySignature!==signature){
      const active=referenceList.contains(document.activeElement)?document.activeElement.dataset.layerId:null;
      gallerySignature=signature;
      cards.clear();
      for(const module of modules){
        const ref=data.references[module.referenceId],item=document.createElement("li"),button=document.createElement("button");
        button.className="composition-reference-card";
        button.type="button";
        button.dataset.layerId=module.layerId;
        button.dataset.referenceId=module.referenceId??"";
        const imageBox=document.createElement("span");
        imageBox.className="composition-reference-image";
        if(ref?.thumb){
          const image=document.createElement("img");
          image.src=ref.thumb;
          image.alt=[ref.title,ref.artist].filter(Boolean).join(" · ");
          imageBox.append(image);
        }else imageBox.textContent=module.referenceId?"Reference image unavailable":"No recorded reference";
        const info=document.createElement("span"),source=document.createElement("span"),title=document.createElement("strong");
        info.className="composition-reference-text";
        source.className="composition-reference-source";
        source.textContent="Layer "+layerNumbers.get(module.layerId)+" · "+module.fragmentId;
        title.textContent=ref?[ref.title,ref.artist].filter(Boolean).join(" · "):(module.referenceId??"Unmatched");
        info.append(source,title);
        button.append(imageBox,info);
        button.title=module.matchOrigin+" · distance "+decimal(module.referenceDistance);
        button.addEventListener("click",()=>{
          const inspected=preview?.modules.find(item=>item.layerId===module.layerId);
          if(inspected&&inspected.referenceId===module.referenceId){
            layerId=module.layerId;liveSelection=null;show();
          }else{
            liveSelection=module.layerId;
            showReferences(modules,layerNumbers);
            referenceNote.textContent="Generate 3D space to inspect this layer in the diagrams.";
          }
        });
        item.append(button);
        cards.set(module.layerId,{item,button});
      }
      referenceList.replaceChildren(...[...cards.values()].map(({item})=>item));
      $("reference-count").textContent=modules.length+(modules.length===1?" layer":" layers");
      if(active)cards.get(active)?.button.focus({preventScroll:true});
    }
    const selected=liveSelection??layerId;
    for(const [id,{button}] of cards)button.setAttribute("aria-pressed",String(id===selected));
    const pending=liveReferences!==null&&assignments(liveReferences)!==assignments(preview?.modules??[]);
    referenceNote.hidden=!pending;
    referenceNote.textContent=pending?"Cards follow the current canvas. Generate 3D space to update the diagrams.":"";
  }

  function refreshGallery(){
    const modules=liveReferences??preview?.modules??[];
    if(liveSelection&&!modules.some(module=>module.layerId===liveSelection))liveSelection=null;
    showReferences(modules,new Map(modules.map((module,index)=>[module.layerId,index+1])));
  }

  function show(){
    preview=integrateComposition(analysis,data,draft,palettes,masks);
    for(const button of variantButtons)button.setAttribute("aria-pressed",String(button.dataset.compositionVariant===draft.variant));
    if(!preview.modules.some(item=>item.layerId===layerId))layerId=preview.hierarchy.dominant??preview.modules[0]?.layerId??"";
    const layerNumbers=new Map(preview.modules.map((item,index)=>[item.layerId,index+1]));
    plot($("source"),preview,layerNumbers,layerId,true);
    plot($("diagram"),preview,layerNumbers,layerId,false,$("show-skeleton").checked);
    refreshGallery();
    select(picker,preview.modules.map(item=>[item.layerId,item.fragmentId+" → "+(item.referenceId??"Missing reference")]),layerId);
    const selected=preview.modules.find(item=>item.layerId===layerId);
    const local=$("local-traces");
    local.setAttribute("viewBox","-0.88 -0.58 1.76 1.16");local.replaceChildren();
    for(const trace of selected?.geometry??[]){
      svg(local,"polyline",{points:trace.points.map(p=>p.join(",")).join(" "),fill:"none",
        stroke:trace.priority==="essential"?"#aa4d38":"#33466c","stroke-width":trace.priority==="essential"?.014:.009});
    }
    const e=preview.evaluation;
    $("evaluation").replaceChildren(
      labelRow("Neighbourhood retained",pct(e.neighbourhoodRetention)),
      labelRow("Direction retained",pct(e.directionRetention)),
      labelRow("Proportion retained",pct(e.proportionRetention)),
      labelRow("Negative space",pct(e.negativeSpace)),
      labelRow("Intersections retained",e.retainedIntersections+" / "+e.intentionalIntersections),
      labelRow("New footprint crossings",String(e.newIntersections)),
      labelRow("Dominant form",e.dominantRemainsLargest==null?"—":e.dominantRemainsLargest?"Largest form retained":"Review scale hierarchy"),
      labelRow("Axis pair",degrees(preview.axes.dominant)+" / "+degrees(preview.axes.secondary)));
    const metrics=preview.features.summary;
    $("features").replaceChildren(labelRow("Source footprint cover",pct(metrics.density)),labelRow("Source overlap",pct(metrics.overlap)),
      labelRow("Source rhythm",pct(metrics.repetition)),labelRow("Source contrast",pct(metrics.contrast)),
      labelRow("Source axis",degrees(preview.features.axis)),labelRow("Balance shift, canvas widths",decimal(e.balanceOffset)),
      labelRow("Reserved core area",pct(e.reservedArea)),labelRow("Source layer count",String(preview.features.elements.length)));
    const labels=Object.values(prototypes).map(item=>[item.id,item.id+" · "+item.title]);
    select($("primary"),[["auto","Automatic · "+preview.spatialPrototype.ranking[0].id],...labels],draft.primary);
    select($("secondary"),[["auto","Automatic"],["none","None"],...labels.filter(([id])=>id!==preview.spatialPrototype.primary.id)],draft.secondary);
    select($("dominant"),[["","Automatic"],...preview.modules.filter(m=>m.role!=="hidden").map(m=>[m.layerId,m.fragmentId])],draft.dominant??"");
    $("layer-mode").value=draft.layerMode;
    const rank=preview.spatialPrototype.ranking.find(x=>x.id===preview.spatialPrototype.primary.id);
    const chosenPrototype=preview.spatialPrototype.primary;
    $("prototype-score").textContent=chosenPrototype.title+" · distance "+decimal(rank?.distance)+" · "+chosenPrototype.topology+
      " · "+chosenPrototype.refs.join(", ")+(preview.spatialPrototype.secondary?" · local influence "+preview.spatialPrototype.secondary.id:"");
    const moduleOptions=draft.modules[layerId];
    $("module-role").value=moduleOptions?.role??"auto";$("module-weight").value=moduleOptions?.weight??1;
    $("lock-core").checked=!!moduleOptions?.locked;
    const table=$("hierarchy");
    table.replaceChildren(...preview.modules.map(module=>{
      const row=document.createElement("tr");
      for(const value of [module.fragmentId,module.referenceId??"—",module.role,decimal(module.dominance),
        module.spatialRole,module.links.length+" relationships"]){
        const td=document.createElement("td");td.textContent=value;row.append(td);
      }
      return row;
    }));
    for(const sync of fields)sync();
    const isApplied=JSON.stringify(saved)===JSON.stringify(draft);
    apply.disabled=isApplied;
    $("status").textContent=isApplied?"Applied to the planar and volumetric grammars.":
      "Preview only. Apply this composition to update the 3D scene.";
  }
  for(const button of variantButtons)button.addEventListener("click",()=>{
    draft.variant=button.dataset.compositionVariant;
    const preset=interpretations[draft.variant];
    draft.integration=.49+preset.alignment*.42;
    draft.local=.50+preset.axisBlend*.49;
    show();
  });
  picker.addEventListener("change",()=>{layerId=picker.value;liveSelection=null;show();});
  for(const [id,key] of [["primary","primary"],["secondary","secondary"],["dominant","dominant"],["layer-mode","layerMode"]]){
    $(id).addEventListener("change",()=>{
      draft[key]=$(id).value;
      if(draft.primary===draft.secondary)draft.secondary="auto";
      show();
    });
  }
  $("show-skeleton").addEventListener("change",show);
  function moduleControl(){
    const core=preview.nodes.find(n=>n.id===layerId);
    draft.modules[layerId]={weight:Math.max(.35,Math.min(1.75,$("module-weight").valueAsNumber||1)),
      role:$("module-role").value,locked:$("lock-core").checked&&!!core,
      core:$("lock-core").checked&&core?{center:core.center,size:core.size,angle:core.angle}:null};
    show();
  }
  for(const id of ["module-role","module-weight","lock-core"])$(id).addEventListener("change",moduleControl);
  apply.addEventListener("click",()=>{
    saved=structuredClone(draft);
    applied=preview;onApply(applied);show();
  });
  return {
    load(next,restored){
      analysis=next;palettes=new Map();masks=new Map();
      liveReferences=null;
      if(liveSelection)layerId=liveSelection;
      liveSelection=null;
      if(restored){
        const number=(n,base,min=0,max=1)=>Number.isFinite(n)?Math.min(max,Math.max(min,n)):base;
        const parameters=Object.fromEntries(Object.entries(translateDefaults).map(([key,value])=>
          [key,typeof value==="number"?number(restored[key],value):value]));
        const modules=Object.fromEntries(Object.entries(restored.modules??{}).filter(([,entry])=>entry&&typeof entry==="object").slice(0,32).map(([id,entry])=>{
          const core=entry.core,valid=core&&[core.center,core.size].every(vector=>Array.isArray(vector)&&vector.length===2&&vector.every(Number.isFinite))&&Number.isFinite(core.angle);
          return [id,{weight:number(entry.weight,1,.35,1.75),role:["auto","dominant","supporting","accent"].includes(entry.role)?entry.role:"auto",
            locked:entry.locked===true&&!!valid,core:valid?{center:core.center.map(x=>number(x,0,-.8,.8)),
              size:core.size.map(x=>number(x,.2,.02,.8)),angle:number(core.angle,0,-360,360)}:null}];
        }));
        saved={...parameters,variant:interpretations[restored.variant]?restored.variant:"balanced",
          primary:prototypes[restored.primary]?restored.primary:"auto",
          secondary:prototypes[restored.secondary]||restored.secondary==="none"?restored.secondary:"auto",
          layerMode:["automatic","depth","height","nested","hybrid"].includes(restored.layerMode)?restored.layerMode:"automatic",
          dominant:typeof restored.dominant==="string"?restored.dominant:"",
          weights:Object.fromEntries(Object.entries(hierarchyWeights).map(([key,value])=>[key,number(restored.weights?.[key],value)])),modules};
      }
      const ids=new Set(next.anchors.map(anchor=>anchor.layer.instanceId));
      saved.modules=Object.fromEntries(Object.entries(saved.modules).filter(([id])=>ids.has(id)));
      if(saved.dominant&&!ids.has(saved.dominant))delete saved.dominant;
      draft=structuredClone(saved);
      applied=integrateComposition(analysis,data,saved,palettes,masks);
      show();return applied;
    },
    enrich(samples,nextMasks){
      palettes=new Map([...samples].map(([id,sample])=>[id,sample.palette]));
      masks=nextMasks;
      applied=integrateComposition(analysis,data,saved,palettes,masks);
      show();
      return applied;
    },
    updateReferences(layers){
      liveReferences=layers.map(({layerId,fragmentId,requestedReferenceId})=>{
        const matches=data.fragments[fragmentId]?.matches??[];
        const assigned=requestedReferenceId&&data.references[requestedReferenceId];
        const referenceId=assigned?requestedReferenceId:matches[0]?.id??null;
        return {layerId,fragmentId,referenceId,
          referenceDistance:matches.find(match=>match.id===referenceId)?.distance??null,
          matchOrigin:assigned?"Layer assignment":referenceId?"Recorded per-fragment fallback":"No reference"};
      });
      refreshGallery();
    },
    applied:()=>applied,
  };
}
