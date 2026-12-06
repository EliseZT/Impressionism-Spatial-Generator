import frozenEvidence from "./engine/hybrid-data.mjs";
import {analyzeCollage} from "./engine/composition-analysis.mjs";
import {defaultFinish,samplePaint} from "./engine/collage-materials.mjs";
import {projections} from "./engine/depth-mapping.mjs";
import {generateHybrid,initial,normalizeSettings} from "./engine/hybrid-engine.mjs";
import {createRenderer} from "./engine/hybrid-renderer.mjs";
import {ruleDefinitions} from "./engine/spatial-rules.mjs";
import {checkPassage,navigationBounds,passageFor,walker} from "./navigation.mjs";
import {attachSoundscape} from "./soundscape-ui.mjs";
import {createCompositionReview} from "./composition-review.mjs";
import {makeCropMask} from "./engine/collage-relations.mjs";
import {attachArtistic} from "./artistic-ui.mjs";
import {referencePalette,surfaceEvidence} from "./engine/painterly.mjs";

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
const atmospheres={
  daylight:{mist:.08,lightLevel:.90,warmth:.66},
  haze:{mist:.47,lightLevel:.75,warmth:.77},
  dusk:{mist:.28,lightLevel:.46,warmth:.11},
};

export function attachSpatial(panel,recordings,expandedReferences={}){
  const evidence={...frozenEvidence,fragments:{...frozenEvidence.fragments},
    references:{...expandedReferences,...frozenEvidence.references}};
  const $=id=>panel.querySelector("#spatial-"+id);
  const status=$("status"),info=$("metrics"),object=$("object");
  const params=$("params"),objectValues=$("coordinates"),view=$("viewport");
  const imageCache=new Map();
  let settings=initial(),source,analysis,composition,geometry,passage,world,selected,queued=0;
  let spatialEdits={},spatialLocks={},display="clay",camera="Perspective",orbitDisplay=null;
  const syncSpatialControls=[];
  let appearance={...defaultFinish},paint=new Map(),sampling=0,passageWidth=2.4,walking=false,dirty=false;
  let atmosphere={...atmospheres.daylight,roughness:.88};
  let painting=Promise.resolve();
  const sound=attachSoundscape(panel,recordings,id=>{
    if(walking)showOrbit();
    choose(id,false);
    view.scrollIntoView({block:"nearest"});
  });
  const review=createCompositionReview(panel,evidence,chosen=>{
    composition=chosen;
    settings.focus=chosen.curation.referenceId??"";
    cancelAnimationFrame(queued);
    rebuild();
    note("The curated composition now drives both spatial grammars.");
  });
  const renderer=createRenderer(view,{onSelect:choose,onTransform:edit,allowFirstPerson:true,onCamera:sound.setPose});
  const artist=attachArtistic(panel,({treatment,sources,references,overrides})=>{
    renderer.setArtistic(treatment,sources,references,overrides);
  });
  const canvas=view.querySelector("canvas");
  const nav=walker(canvas,renderer,({position})=>{
    $("position").textContent="X "+format(position[0])+" · Y "+format(position[1])+" · Z "+format(position[2])+" m";
  });

  function note(message){status.textContent=message;}
  function draw(){
    renderer.setDisplay(display);
    const guides=display==="artistic"?$("art-guides").checked:$("guides").checked;
    renderer.setGrid(display!=="artistic"||guides);
    renderer.render(geometry,walking?null:selected,guides);
  }
  function rebuild({fit=false}={}){
    const previous=selected;
    passage=passageFor(settings.globals.span,passageWidth);
    geometry=generateHybrid(analysis,evidence,{...settings,referenceEdits:spatialEdits,referenceLocks:spatialLocks},
      {extraVoids:[passage.zone],opacityShapes:true,composition});
    world=navigationBounds(geometry,passage);
    const clear=checkPassage(passage,world);
    $("passage").textContent=clear
      ?format(passage.width)+" m wide · "+format(passage.headroom)+" m headroom · route clear"
      :"The passage intersects a geometry element.";
    $("walk").disabled=!clear;
    if(!clear&&walking) showOrbit();
    nav.update(passage,world);
    const {count,top}=geometry.summary;
    const validation=geometry.validation;
    info.textContent=count+" elements · "+format(top)+" m high · "+(validation?.connections??0)+" verified joints"+
      (validation?.heldForClearance?" · "+validation.heldForClearance+" geometry conflicts":"");
    options(object,[["","Select an element"],...geometry.elements.map((e,index)=>
      [e.id,(index+1)+". "+(e.bridge?"Cross-level link":e.kind)+" · "+e.source.fragmentId])]);
    choose(geometry.elements.some(e=>e.id===previous)?previous:null,false);
    sound.setScene(source,geometry,settings.globals.span);
    draw();
    if(fit)renderer.fit(settings.globals.span);
  }
  function schedule(){
    if(!analysis)return;
    cancelAnimationFrame(queued);
    queued=requestAnimationFrame(()=>rebuild());
  }
  function choose(id,followSound=true){
    selected=id||null;
    object.value=selected??"";
    renderer.attach(walking?null:selected);
    objectValues.replaceChildren();
    const element=geometry?.elements.find(row=>row.id===selected);
    artist.choose(element);
    $("lock").disabled=!element;
    $("lock").textContent=element?.locked?"Unlock element":"Lock element";
    if(!element){$("object-source").textContent="";return;}
    if(followSound)sound.selectLayer(element.source.layerId);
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
        Object.assign(input,{type:"number",min,max,step,value:element[key][index].toFixed(2),disabled:element.locked});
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
    if(spatialLocks[id])return;
    spatialEdits[id]=patch;
    rebuild();
    if(geometry.adjustments.some(action=>action.id===id)){
      note("The edit conflicts with a reserved space. The element is hidden until the conflict is resolved.");
    }else note("Object transform applied.");
  }

  function textureFor(url){
    let pending=imageCache.get(url);
    if(pending)imageCache.delete(url);
    else{
      const img=new Image();
      img.src=url;
      pending=img.decode().then(()=>img).catch(()=>null);
    }
    imageCache.set(url,pending);
    if(imageCache.size>96)imageCache.delete(imageCache.keys().next().value);
    return pending;
  }
  async function sample(next){
    const ticket=++sampling,anchors=next.anchors;
    const refs=[...new Set(anchors.map(anchor=>anchor.ref?.id).filter(Boolean))];
    const entries=Promise.all(refs.map(async id=>{
      const image=await textureFor(evidence.references[id].thumb);
      return [id,image?referencePalette(image):[]];
    }));
    const samples=await Promise.all(anchors.map(async ({fragment,layer})=>{
      const image=await textureFor(fragment.thumb);
      return image?[layer.instanceId,samplePaint(image,layer),makeCropMask(image,layer)]:null;
    }));
    const matched=new Map(await entries);
    if(ticket!==sampling)return;
    paint=new Map(samples.filter(sample=>sample?.[1]).map(([id,material])=>[id,material]));
    applyFinish();
    artist.useSources(new Map([...paint].map(([id,item])=>[id,{...item,evidence:surfaceEvidence(item)}])),matched);
    composition=review.enrich(paint,new Map(samples.filter(Boolean).map(([id,,mask])=>[id,mask])));
    rebuild();
  }
  function applyFinish(){
    renderer.setPaint(paint,appearance.finish,appearance.brushStrength);
  }

  function load(collage,restored){
    const next=analyzeCollage(collage,evidence);
    const layerIds=new Set(next.anchors.map(anchor=>anchor.layer.instanceId));
    const retained=[...layerIds].filter(id=>analysis?.anchors.some(anchor=>anchor.layer.instanceId===id));
    if(analysis&&retained.length!==layerIds.size) selected=null;
    settings=normalizeSettings(restored?.settings??settings,next);
    settings.edits=Object.fromEntries(Object.entries(settings.edits).filter(([id])=>!id.startsWith("bridge/")));
    source=collage;analysis=next;dirty=false;
    composition=review.load(next,restored?.composition?.parameters);
    $("projection").value=settings.projection;
    $("seed").value=settings.seed;
    for(const sync of syncSpatialControls)sync();
    settings.focus=composition.curation.referenceId??"";
    paint=new Map([...paint].filter(([id])=>layerIds.has(id)));
    cancelAnimationFrame(queued);
    rebuild({fit:!walking});
    painting=sample(next);
    note(next.anchors.length+" collage layers translated into spatial geometry.");
  }
  function markDirty(layers){
    dirty=true;
    review.updateReferences(layers);
    note("Collage edited. Select Generate 3D space to update this composition.");
  }

  function showOrbit(){
    walking=false;nav.stop();
    if(orbitDisplay){
      display=orbitDisplay;$("display").value=display;orbitDisplay=null;
      draw();
    }
    $("orbit").setAttribute("aria-pressed","true");
    $("walk").setAttribute("aria-pressed","false");
    $("walk-controls").hidden=true;
    $("inspection").hidden=false;
    canvas.removeAttribute("aria-describedby");
    renderer.attach(selected);
  }
  function showWalk(){
    if(walking)return;
    walking=true;
    orbitDisplay=display;display="artistic";$("display").value=display;
    $("orbit").setAttribute("aria-pressed","false");
    $("walk").setAttribute("aria-pressed","true");
    $("walk-controls").hidden=false;
    $("inspection").hidden=true;
    canvas.setAttribute("aria-describedby","spatial-walk-help");
    draw();
    nav.start(passage,world);
  }
  async function exportScene(){
    while(true){
      const pending=painting;
      await pending;
      if(pending===painting)break;
    }
    cancelAnimationFrame(queued);
    rebuild();
    const pack={schema:"inhabiting-perception.spatial-studio/v1",collage:source,composition,settings,geometry,appearance,atmosphere,
      artistic:artist.export(geometry.elements),
      review:{display,camera,spatialEdits,spatialLocks},
      soundscape:sound.export(),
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
    syncSpatialControls.push(()=>{
      input.value=key==="passageWidth"?passageWidth:settings.globals[key];
      output.value=format(input.valueAsNumber);
    });
  }
  options($("projection"),projections.map(value=>[value,value]));
  $("projection").value=settings.projection;
  $("projection").addEventListener("change",()=>{settings.projection=$("projection").value;schedule();});
  $("seed").addEventListener("change",()=>{
    const n=$("seed").valueAsNumber;
    if(Number.isFinite(n))settings.seed=Math.round(bounded(n,0,999999));
    $("seed").value=settings.seed;schedule();
  });
  $("camera").addEventListener("change",()=>{
    if(walking)showOrbit();
    camera=$("camera").value;
    $("section-control").hidden=camera!=="Section";
    renderer.setView(camera);
  });
  $("section").addEventListener("input",()=>renderer.setSection($("section").valueAsNumber));
  $("display").addEventListener("change",()=>{display=$("display").value;draw();});
  $("art-guides").addEventListener("change",draw);
  const atmosControls={mist:$("mist"),lightLevel:$("light"),warmth:$("warmth")};
  function applyAtmosphere(){
    for(const [key,input] of Object.entries(atmosControls)){
      input.value=atmosphere[key];
      input.parentElement.querySelector("output").value=Math.round(atmosphere[key]*100)+"%";
    }
    renderer.setAtmosphere(atmosphere);
  }
  $("atmosphere").addEventListener("change",()=>{
    const preset=atmospheres[$("atmosphere").value];
    if(preset){atmosphere={...atmosphere,...preset};applyAtmosphere();}
  });
  for(const [key,input] of Object.entries(atmosControls))input.addEventListener("input",()=>{
    atmosphere[key]=input.valueAsNumber;
    $("atmosphere").value="custom";
    applyAtmosphere();
  });
  $("guides").addEventListener("change",draw);
  $("orbit").addEventListener("click",showOrbit);
  $("walk").addEventListener("click",showWalk);
  $("reset-walk").addEventListener("click",()=>{nav.reset();canvas.focus({preventScroll:true});});
  $("flight").addEventListener("change",()=>{
    const enabled=$("flight").checked;
    nav.setFlight(enabled);
    for(const button of panel.querySelectorAll('[data-walk="up"],[data-walk="down"]'))button.disabled=!enabled;
    canvas.focus({preventScroll:true});
  });
  $("export").addEventListener("click",exportScene);
  $("lock").addEventListener("click",()=>{
    const item=geometry.elements.find(element=>element.id===selected);
    if(!item)return;
    if(item.locked){
      spatialEdits[item.id]={position:item.position,rotation:item.rotation,scale:item.scale};
      delete spatialLocks[item.id];
    }else spatialLocks[item.id]={position:item.position,rotation:item.rotation,scale:item.scale};
    rebuild();
  });
  function snapshot(){
    return structuredClone({settings,composition:{parameters:composition?.parameters},appearance,atmosphere,
      artistic:artist.export([]),review:{display,camera,spatialEdits,spatialLocks},
      soundscape:sound.export(),navigation:{passageWidth}});
  }
  function restore(collage,pack){
    analyzeCollage(collage,evidence);
      const verifyTransforms=records=>Object.fromEntries(Object.entries(records??{}).filter(([id,row])=>
        id.length<=255&&row&&["position","rotation","scale"].every(key=>Array.isArray(row[key])&&row[key].length===3&&row[key].every(value=>Number.isFinite(value)&&Math.abs(value)<3600))&&
        row.scale.every(n=>n>=.03&&n<=30)).slice(0,240));
      spatialEdits=verifyTransforms(pack.review?.spatialEdits);spatialLocks=verifyTransforms(pack.review?.spatialLocks);
      artist.restore(pack.artistic,pack.appearance);
      if(pack.atmosphere){
        for(const key of Object.keys(atmosControls))if(Number.isFinite(pack.atmosphere[key]))atmosphere[key]=bounded(pack.atmosphere[key],0,1);
        $("atmosphere").value="custom";applyAtmosphere();
      }
      if(Number.isFinite(pack.navigation?.passageWidth))passageWidth=bounded(pack.navigation.passageWidth,1.2,4.5);
      const incoming=pack.review?.display;
      if([...$("display").options].some(option=>option.value===incoming)){$("display").value=incoming;display=incoming;}
      if(walking)showOrbit();
      load(collage,pack);
      sound.restore(pack.soundscape);
      const savedView=pack.review?.camera;
      if([...$("camera").options].some(option=>option.value===savedView)){
        camera=savedView;$("camera").value=camera;$("section-control").hidden=camera!=="Section";renderer.setView(camera);
      }
  }
  $("restore").addEventListener("click",()=>$("file").click());
  $("file").addEventListener("change",async()=>{
    const file=$("file").files[0];if(!file)return;
    try{
      if(file.size>12*1024*1024)throw new Error("Choose a spatial export smaller than 12 MB.");
      const pack=JSON.parse(await file.text());
      if(pack.schema!=="inhabiting-perception.spatial-studio/v1"||
        pack.composition?.schema!=="inhabiting-perception.constructivist-composition/v2")throw new Error("Choose an export from this translation version.");
      restore(pack.collage,pack);
      await painting;
      note("Spatial configuration restored from the saved collage. The live collage canvas is available above.");
    }catch(error){note(error.message);}
    finally{$("file").value="";}
  });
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
  applyAtmosphere();
  return {load,markDirty,snapshot,restore,
    register(asset){evidence.fragments[asset.id]={id:asset.id,paintingId:asset.painting_id,
      title:asset.name,category:asset.category,size:asset.dimensions,thumb:"/"+asset.thumbnail,
      features:asset.features,matches:asset.matches.weighted};},
    reset(){
      ++sampling;cancelAnimationFrame(queued);sound.pause();
      if(walking)showOrbit();
      spatialEdits={};spatialLocks={};settings=initial();paint=new Map();selected=null;source=analysis=undefined;
      artist.restore(undefined,defaultFinish);
      sound.restore(null);
      atmosphere={...atmospheres.daylight,roughness:.88};
      $("atmosphere").value="daylight";applyAtmosphere();
      passageWidth=2.4;camera="Perspective";display="clay";
      $("camera").value=camera;$("display").value=display;renderer.setView(camera);
    },
  };
}
