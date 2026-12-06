import {clamp,radians,resolveFeatures} from "./composition-analysis.mjs";
import {sizeBounds,projections} from "./depth-mapping.mjs";
import {candidates,compositionCandidates,defaultGenerators,kinds} from "./hybrid-generators.mjs";
import {defaultRules,ruleDefinitions} from "./spatial-rules.mjs";
import {planReferenceSpace} from "./reference-spatial.mjs";

export const globalDefaults={
  planarInfluence:.84,volumetricInfluence:.87,collageInfluence:.64,referenceInfluence:.60,
  complexity:.75,randomness:.31,coherence:.72,span:16,
};
export const initial=()=>({seed:614,projection:"Hybrid Projection",focus:"",globals:{...globalDefaults},
  generators:structuredClone(defaultGenerators),rules:structuredClone(defaultRules),edits:{},locks:{}});

const numeric=(input,baseline,low,high)=>Number.isFinite(input)?clamp(input,low,high):baseline;
const vec=(value,base,low,high)=>base.map((x,i)=>numeric(value?.[i],x,low,high));
const ruleIDs=new Set(ruleDefinitions.map(rule=>rule.id));

export function normalizeSettings(value,analysis) {
  const state=initial();
  state.seed=Math.round(numeric(value?.seed,state.seed,0,999999));
  if(projections.includes(value?.projection)) state.projection=value.projection;
  if(analysis.candidates.some(row=>row.id===value?.focus)) state.focus=value.focus;
  for(const [key,x] of Object.entries(state.globals)) state.globals[key]=numeric(value?.globals?.[key],x,key==="span"?6:0,key==="span"?30:1);
  for(const kind of kinds){
    const raw=value?.generators?.[kind],g=state.generators[kind];
    if(!raw) continue;
    Object.assign(g,{
      enabled:typeof raw.enabled==="boolean"?raw.enabled:g.enabled,
      count:Math.round(numeric(raw.count,g.count,1,kind==="Void"?4:24)),
      dimensions:vec(raw.dimensions,g.dimensions,.06,14),offset:vec(raw.offset,g.offset,-12,12),
      rotation:vec(raw.rotation,g.rotation,-360,360),density:numeric(raw.density,g.density,0,1),
      curvature:numeric(raw.curvature,g.curvature,0,1),
    });
  }
  for(const def of ruleDefinitions){
    const raw=value?.rules?.[def.id],r=state.rules[def.id];
    if(!raw) continue;
    const limits=vec(raw.range,r.range,0,4).sort((a,b)=>a-b);
    Object.assign(r,{
      enabled:typeof raw.enabled==="boolean"?raw.enabled:r.enabled,
      weight:numeric(raw.weight,r.weight,0,1),intensity:numeric(raw.intensity,r.intensity,0,1),
      priority:Math.round(numeric(raw.priority,r.priority,0,120)),range:limits,
      kinds:Array.isArray(raw.kinds)?[...new Set(raw.kinds.filter(kind=>kinds.includes(kind)))]:r.kinds,
      feature:typeof raw.feature==="string"&&Object.hasOwn(analysis.collage,raw.feature)?raw.feature:r.feature,
    });
  }
  const legalIds=new Set();
  for(const kind of kinds.slice(0,-1)) for(const anchor of analysis.anchors) for(let repeat=0;repeat<30;repeat++) {
    legalIds.add(kind.toLowerCase()+"/"+anchor.layer.instanceId+"/"+repeat);
  }
  for(const field of ["edits","locks"]) {
    for(const [id,row] of Object.entries(value?.[field]??{}).slice(0,200)){
      if((!legalIds.has(id)&&!/^bridge\/[0-9]+$/.test(id))||!row) continue;
      const base={position:vec(row.position,[0,1,0],-36,36),rotation:vec(row.rotation,[0,0,0],-3600,3600),
        scale:vec(row.scale,[1,1,1],.03,30)};
      if(field==="edits") state.edits[id]=base;
      if(field==="locks"&&kinds.slice(0,-1).includes(row.kind)){
        state.locks[id]={...base,id,kind:row.kind,curvature:numeric(row.curvature,.5,0,1),
          variant:numeric(row.variant,0,0,2),frame:String(row.frame??"Manual").slice(0,40),
          layerIndex:numeric(row.layerIndex,0,0,32),source:row.source??{},
          trace:Array.isArray(row.trace)?row.trace.filter(r=>r&&(ruleIDs.has(r.id)||r.id==="circulation")).slice(0,30):[]};
        if(row.bridge===true&&legalIds.has(row.from)&&legalIds.has(row.to)){
          Object.assign(state.locks[id],{bridge:true,from:row.from,to:row.to,endpointSource:row.endpointSource??{}});
        }
      }
    }
  }
  return state;
}

function strength(def,rule,signal,global){
  if(!rule.enabled||rule.weight===0||rule.intensity===0) return 0;
  const influence=def.group==="Planar"?global.planarInfluence:global.volumetricInfluence;
  const [lo,hi]=rule.range;
  return (lo+(hi-lo)*(.13+.87*featureStrength(rule.feature,signal)))*rule.weight*rule.intensity*influence;
}

function featureStrength(feature,value) {
  if(feature==="axis") return Math.abs(Math.sin(radians(value??0)*2));
  if(feature==="proportion") return clamp(Math.abs(Math.log2(Math.max(.01,value??1)))/2);
  return clamp(value??0);
}

function applyRule(element,def,amount,anchor,analysis,rule) {
  const p=element.position,r=element.rotation,s=element.scale;
  const t=anchor.index/Math.max(1,analysis.anchors.length-1), side=Math.sign(anchor.u)||1;
  const theta=radians(anchor.signal.axis), sign=Math.sign(Math.sin(theta*2))||1;
  const wave=Math.sin((anchor.index+Number(element.id.split("/").at(-1)))*2.21);
  const axis=-anchor.signal.axis;
  const aim=(index,value,ratio)=>{
    const delta=(((value-r[index]+180)%360+360)%360)-180;
    r[index]+=delta*clamp(ratio);
  };
  switch(def.id){
    case "axis":aim(1,axis,amount*.75);break;
    case "alignment":aim(1,Math.round(axis/45)*45,amount*.61);break;
    case "repetition":p[2]+=wave*amount*.82;break;
    case "rhythm":p[0]+=wave*amount*.65;s[0]*=1+.19*wave*amount;break;
    case "overlap":p[0]-=side*amount*1.35;p[2]*=1-amount*.12;break;
    case "contrast":s[0]*=1+amount*(t+.16);s[1]*=1+amount*.65*(1-t);break;
    case "centrality":p[0]*=1-amount*.32;p[2]*=1-amount*.32;break;
    case "figureGround":p[0]+=side*amount*.72;break;
    case "densityGradient":p[2]-=Math.sign(p[2])*amount*(.35+t);p[0]+=side*amount*.45*t;break;
    case "diagonalTension":aim(1,axis+sign*33,amount*.57);p[2]+=sign*amount*(t-.5);break;
    case "fragmentation":p[0]+=side*amount*(.75+Math.abs(wave));p[2]+=wave*amount*1.05;break;
    case "stacking":p[1]+=amount*(.75+t*3.1);break;
    case "suspension":p[1]+=amount*(1.35+t*2.30);break;
    case "inclination":r[0]+=sign*amount*28;r[2]+=amount*(14+10*wave);break;
    case "intersection":p[0]-=side*amount*2.4;p[1]+=wave*amount*.78;aim(1,r[1]+45*sign,amount*.42);break;
    case "heightGradient":p[1]+=amount*(.28+t*2.9);s[1]*=1+amount*.52;break;
    case "depthShift":p[2]+=(t-.45)*amount*4.1;break;
    case "spatialRotation":r[0]+=amount*13*wave;r[1]+=amount*22*sign;r[2]-=amount*25*wave;break;
    case "multiLevel":p[1]+=amount*(Math.round(t*3)+.35*wave);break;
    default:return;
  }
  element.trace.push({id:def.id,feature:rule.feature,value:anchor.signal[rule.feature]??null,amount,priority:rule.priority});
}

function createVoids(g,analysis,settings) {
  if(!g.enabled) return [];
  const def=ruleDefinitions.find(r=>r.id==="verticalVoid");
  const rule=settings.rules.verticalVoid;
  const cap=rule.kinds.includes("Void")?strength(def,rule,analysis.collage[rule.feature],settings.globals):0;
  const ground=settings.rules.figureGround;
  const figure=ruleDefinitions.find(r=>r.id==="figureGround");
  const margin=ground.kinds.includes("Void")?strength(figure,ground,analysis.collage[ground.feature],settings.globals):0;
  const [w,h,d]=g.dimensions;
  const angle=g.rotation[1]*Math.PI/180;
  return Array.from({length:g.count},(_,i)=>{
    const width=w*(1+.29*cap+.11*margin),depth=d*(1+.24*cap);
    const position=[g.offset[0]-analysis.centroid[0]*settings.globals.span*margin*.5+(i-(g.count-1)/2)*(width+.65),
      Math.max(0,g.offset[1]),g.offset[2]-analysis.centroid[1]*settings.globals.span*margin*.55];
    return {id:"void-"+i,kind:"Void",position,rotation:[0,g.rotation[1],0],scale:[width,h,depth],
      half:[(Math.abs(Math.cos(angle))*width+Math.abs(Math.sin(angle))*depth)/2,
        h/2,(Math.abs(Math.sin(angle))*width+Math.abs(Math.cos(angle))*depth)/2],
      trace:[...(cap?[{id:def.id,feature:rule.feature,value:analysis.collage[rule.feature],amount:cap,priority:rule.priority}]:[]),
        ...(margin?[{id:figure.id,feature:ground.feature,value:analysis.collage[ground.feature],amount:margin,priority:ground.priority}]:[])]};
  });
}

function intersects(element,voidZone) {
  const box=sizeBounds(element), p=element.position, v=voidZone.position, half=voidZone.half;
  return Math.abs(p[0]-v[0])<box[0]+half[0] && Math.abs(p[2]-v[2])<box[2]+half[2] &&
         p[1]+box[1]>v[1] && p[1]-box[1]<v[1]+half[1]*2;
}

function keepVoid(element,voids,adjustments) {
  for(const zone of voids){
    if(!intersects(element,zone)) continue;
    if(element.locked||element.bridge) {
      adjustments.push({id:element.id,void:zone.id,action:"suppressed"});
      return false;
    }
    const before=element.position[0], side=Math.sign(before-zone.position[0])||1;
    element.position[0]=zone.position[0]+side*(zone.half[0]+sizeBounds(element)[0]+.14);
    const circulation=zone.trace[0]?.id==="circulation";
    element.trace.push({id:circulation?"circulation":"verticalVoid",amount:Math.abs(element.position[0]-before),
      priority:"hard constraint",feature:circulation?"walkway":"negativeSpace"});
    adjustments.push({id:element.id,void:zone.id,action:"relocated"});
  }
  if(voids.some(zone=>intersects(element,zone))){
    adjustments.push({id:element.id,action:"suppressed by multiple voids"});
    return false;
  }
  return true;
}

function bridges(elements,settings,anchors,composition) {
  const def=ruleDefinitions.find(x=>x.id==="bridging"),r=settings.rules.bridging;
  const g=settings.generators;
  const kind=["Line","Curve"].find(kind=>g[kind].enabled&&r.kinds.includes(kind));
  if(!r.enabled||!kind) return [];
  const nodes=elements.filter(e=>["Plane","Volume","Surface","Line","Curve"].includes(e.kind)&&r.kinds.includes(e.kind)&&
    (composition?e.composition?.primitive==="primary":["Plane","Volume","Surface"].includes(e.kind)));
  const planned=[];
  if(composition){
    const byId=new Map(nodes.map(node=>[node.composition.nodeId,node]));
    for(const edge of composition.links){
      const endpoints=[byId.get(edge.a),byId.get(edge.b)];
      if(endpoints.some(node=>!node))continue;
      const [a,b]=endpoints.sort((a,b)=>a.position[1]-b.position[1]);
      const rise=b.position[1]-a.position[1],run=Math.hypot(b.position[0]-a.position[0],b.position[2]-a.position[2]);
      if(rise>=.25&&rise<=5.2&&run>=.44&&run<=settings.globals.span*.55)planned.push({a,b,edge});
    }
  }else for(let side of [-1,1]){
    const pool=nodes.filter(e=>e.position[0]*side>0).sort((a,b)=>a.position[1]-b.position[1]);
    let pick;
    for(const a of pool)for(const b of pool){
      if(a.source.layerId===b.source.layerId) continue;
      const rise=b.position[1]-a.position[1];
      const run=Math.hypot(b.position[0]-a.position[0],b.position[2]-a.position[2]);
      if(rise<.4||rise>3.5||run<1.35||run>6.2)continue;
      const criterion=Math.abs(run-3.5)*.35+rise*.18;
      if(!pick||criterion<pick.criterion) pick={a,b,criterion};
    }
    if(pick)planned.push(pick);
  }
  const list=[];
  for(const {a,b,edge} of planned){
    const author=anchors[a.layerIndex];
    const amount=strength(def,r,author.signal[r.feature],settings.globals);
    if(amount<.025) continue;
    const p=[a.position[0],a.position[1]+Math.min(.3,a.scale[1]*.47),a.position[2]];
    const q=[b.position[0],b.position[1]+Math.min(.3,b.scale[1]*.47),b.position[2]];
    const [dx,dy,dz]=q.map((n,i)=>n-p[i]);
    const id="bridge/"+list.length;
    list.push({id,kind,position:p.map((n,i)=>(n+q[i])/2),
      rotation:[0,-Math.atan2(dz,dx)*180/Math.PI,Math.atan2(dy,Math.hypot(dx,dz))*180/Math.PI],
      scale:[Math.hypot(dx,dy,dz),.17+amount*.1,.36+amount*.78],frame:"Cross-level link",
      curvature:kind==="Line"?0:.2,variant:0,bridge:true,layerIndex:a.layerIndex,locked:false,
      source:a.source,endpointSource:b.source,from:a.id,to:b.id,
      ...(edge?{composition:{relationId:edge.id,relationType:edge.type,from:edge.a,to:edge.b}}:{}),
      trace:[{id:def.id,amount,priority:r.priority,feature:r.feature,value:author.signal[r.feature]}]});
  }
  return list;
}

function compositionVoid(composition,settings){
  const region=composition.voidRegion;
  if(!region||!settings.generators.Void.enabled)return [];
  const span=settings.globals.span;
  const width=region.size[0]*span,depth=region.size[1]*span,height=settings.generators.Void.dimensions[1];
  return [{id:region.id,kind:"Void",position:[region.center[0]*span,0,region.center[1]*span],
    rotation:[0,0,0],scale:[width,height,depth],half:[width/2,height/2,depth/2],
    trace:[{id:"verticalVoid",feature:"translated-negative-space",priority:"hard constraint",amount:width*depth}]}];
}

export function generateHybrid(analysis,data,settings,{extraVoids=[],opacityShapes=false,composition=null}={}) {
  if(composition?.schema==="inhabiting-perception.constructivist-composition/v2"){
    return generateReferenceScene(composition,settings,extraVoids);
  }
  const globals=settings.globals;
  const anchors=resolveFeatures(analysis,settings.focus,{...globals,data});
  const settingsForGenerators={...globals,seed:settings.seed,projection:settings.projection,generators:settings.generators,opacityShapes};
  const defs=[...ruleDefinitions].sort((a,b)=>settings.rules[a.id].priority-settings.rules[b.id].priority||a.id.localeCompare(b.id));
  const voids=[...(composition?compositionVoid(composition,settings):createVoids(settings.generators.Void,analysis,settings)),...extraVoids];
  const adjustments=[];
  const forms=composition?compositionCandidates(composition,anchors,settingsForGenerators):candidates(anchors,settingsForGenerators);
  const compositionNodes=new Map(composition?.nodes.map(node=>[node.id,node]));
  const crossings=new Set(composition?.links.filter(edge=>edge.type==="intersection").flatMap(edge=>[edge.a,edge.b]));
  let elements=forms.map(element=>{
    const a=anchors[element.layerIndex];
    const node=compositionNodes.get(element.composition?.nodeId);
    const anchor=node?{...a,u:node.center[0],signal:{...a.signal,axis:node.angle,
      diagonal:Math.abs(Math.sin(radians(node.angle)*2)),overlap:crossings.has(node.id)?a.signal.overlap:0}}:a;
    const origin=node?{position:[...element.position],rotation:[...element.rotation],scale:[...element.scale]}:null;
    for(const def of defs){
      const r=settings.rules[def.id];
      if(!r.kinds.includes(element.kind)) continue;
      if(node&&["intersection","overlap","stacking"].includes(def.id)&&!crossings.has(node.id))continue;
      let amount=strength(def,r,anchor.signal[r.feature],globals);
      if(node)amount*=def.group==="Planar"?.30:.48;
      if(amount>0){
        applyRule(element,def,amount,anchor,analysis,r);
      }
    }
    if(origin){
      const margin=Math.min(.24,settings.globals.span*.012);
      for(const axis of [0,2]){
        element.position[axis]=clamp(element.position[axis],origin.position[axis]-margin,origin.position[axis]+margin);
        element.scale[axis]=clamp(element.scale[axis],origin.scale[axis]*.90,origin.scale[axis]*1.10);
      }
      element.rotation[1]=clamp(element.rotation[1],origin.rotation[1]-7,origin.rotation[1]+7);
    }
    for(let i=0;i<3;i++) element.scale[i]=clamp(element.scale[i],.06,18);
    element.position[1]=clamp(element.position[1],sizeBounds(element)[1]+.035,18);
    if(Object.hasOwn(settings.edits,element.id)) Object.assign(element,structuredClone(settings.edits[element.id]));
    return Object.hasOwn(settings.locks,element.id)?{...structuredClone(settings.locks[element.id]),locked:true}:element;
  });
  const ids=new Set(elements.map(e=>e.id));
  for(const [id,record] of Object.entries(settings.locks)) if(!ids.has(id)&&settings.generators[record.kind]?.enabled) {
    elements.push({...structuredClone(record),locked:true});
  }
  elements=elements.filter(e=>keepVoid(e,voids,adjustments));
  const connectors=bridges(elements,settings,anchors,composition).map(e=>{
    if(Object.hasOwn(settings.locks,e.id)) return {...structuredClone(settings.locks[e.id]),locked:true};
    if(Object.hasOwn(settings.edits,e.id)) Object.assign(e,structuredClone(settings.edits[e.id]));
    return e;
  }).filter(e=>keepVoid(e,voids,adjustments));
  elements.push(...connectors.filter(e=>!elements.some(other=>other.id===e.id)));
  const summary=summarizeGeometry(elements,voids);
  return {schema:"inhabiting-perception.hybrid-geometry/v1",seed:settings.seed,projection:settings.projection,
    coordinateSystem:{up:"Y",plan:"XZ",unit:"m"},elements,voids,adjustments,summary,
    ...(composition?{compositionSource:composition.curation}:{})};
}

function summarizeGeometry(elements,voids){
  const rulesApplied=[...new Set([...elements,...voids].flatMap(e=>e.trace.map(row=>row.id)))];
  const summary={count:elements.length,voids:voids.length,bridges:elements.filter(e=>e.bridge||e.frame==="Cross-level link").length,
    top:Math.max(0,...elements.map(e=>e.position[1]+sizeBounds(e)[1])),rules:rulesApplied,
    orientation:{
      horizontal:elements.filter(e=>Math.max(Math.abs(e.rotation[0]),Math.abs(e.rotation[2]))%180<18).length,
      inclinedOrVertical:elements.filter(e=>Math.max(Math.abs(e.rotation[0]),Math.abs(e.rotation[2]))%180>=18).length,
    }};
  return summary;
}

function segmentContact(element,node){
  const [yaw,pitch]=element.rotation.slice(1).map(radians);
  const [x,y,z]=node.point.map((p,i)=>p-element.position[i]);
  const vx=x*Math.cos(yaw)-z*Math.sin(yaw),vz=x*Math.sin(yaw)+z*Math.cos(yaw);
  const coordinate=[vx*Math.cos(pitch)+y*Math.sin(pitch),-vx*Math.sin(pitch)+y*Math.cos(pitch),vz];
  return coordinate.every((value,i)=>Math.abs(value)<=element.scale[i]/2+.048);
}

function generateReferenceScene(composition,settings,extraVoids){
  const plan=planReferenceSpace(composition,settings,extraVoids),voids=[...plan.voids,...extraVoids];
  const geometryById=new Map(plan.elements.map(element=>[element.id,element]));
  const adjustments=[];
  const elements=plan.elements.map(element=>{
    const locked=settings.referenceLocks?.[element.id],edited=settings.referenceEdits?.[element.id];
    if(locked)return {...element,...structuredClone(locked),locked:true};
    return edited?{...element,...structuredClone(edited)}:element;
  }).filter(element=>{
    const clash=voids.find(zone=>intersects(element,zone));
    if(!clash)return true;
    adjustments.push({id:element.id,void:clash.id,action:element.locked?"locked geometry conflicts and is hidden":"member withheld for clearance"});
    return false;
  });
  for(const id of Object.keys(settings.referenceLocks??{})){
    if(!geometryById.has(id))adjustments.push({id,action:"locked element unavailable in the current prototype"});
  }
  const built=new Map(elements.map(element=>[element.id,element])),points=new Map(plan.skeleton.nodes.map(node=>[node.id,node]));
  const segments=plan.skeleton.segments.map(edge=>{
    const member=built.get(edge.memberId);
    const status=!member?"suppressed":segmentContact(member,points.get(edge.from))&&segmentContact(member,points.get(edge.to))?
      "connected":"detached by manual transform";
    return {...edge,status};
  });
  const segmentById=new Map(segments.map(edge=>[edge.memberId,edge]));
  const relationships=plan.relationships.map(relation=>{
    const verified=relation.memberIds.filter(id=>segmentById.get(id)?.status==="connected");
    return {...relation,verifiedMemberIds:verified,realized:relation.memberIds.length?
      verified.length===relation.memberIds.length:null};
  });
  const summary=summarizeGeometry(elements,voids);
  const world=[0,1,2].map(i=>{
    const extents=elements.map(e=>[e.position[i]-sizeBounds(e)[i],e.position[i]+sizeBounds(e)[i]]);
    return [Math.min(0,...extents.map(x=>x[0])),Math.max(0,...extents.map(x=>x[1]))];
  });
  return {schema:"inhabiting-perception.hybrid-geometry/v1",seed:settings.seed,projection:settings.projection,
    coordinateSystem:{up:"Y",plan:"XZ",unit:"m"},elements,voids,adjustments,summary,
    compositionSource:composition.curation,spatialSkeleton:{...plan.skeleton,segments,bounds:world},relationships,
    validation:{connections:segments.filter(edge=>edge.status==="connected").length,
      detached:segments.filter(edge=>edge.status==="detached by manual transform").length,
      heldForClearance:adjustments.length,protectedZones:voids.length}};
}
