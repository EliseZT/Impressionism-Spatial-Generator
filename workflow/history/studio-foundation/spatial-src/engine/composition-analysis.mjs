import {validateCollage} from "./translation.mjs";

export const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x));
export const radians=x=>x*Math.PI/180;
const mean=items=>items.length?items.reduce((a,b)=>a+b,0)/items.length:0;
const feature=(f,key)=>Number.isFinite(f?.[key])?f[key]:0;
const histogram=f=>Array.from({length:8},(_,i)=>Math.max(0,feature(f,"direction_"+i)));

function direction(hist) {
  let x=0,y=0,sum=0;
  hist.forEach((w,i)=>{
    const theta=radians(i*22.5+11.25)*2;
    x+=Math.cos(theta)*w;y+=Math.sin(theta)*w;sum+=w;
  });
  return {angle:sum?Math.atan2(y,x)*90/Math.PI:0,confidence:sum?Math.hypot(x,y)/sum:0};
}

export function summarizeReference(reference) {
  const f=reference.features,g=reference.geometry,d=direction(histogram(f));
  return {
    axis:d.angle,direction:d.confidence,proportion:g.aspect,overlap:null,
    hierarchy:clamp(feature(f,"long_contour_share")),repetition:clamp((Math.abs(feature(f,"repeat_x"))+Math.abs(feature(f,"repeat_y")))/2),
    density:clamp(feature(f,"edge_share")*1.9),densityGradient:clamp(Math.abs(feature(f,"density_tb_delta"))*2),
    centrality:clamp(1-Math.hypot(g.edgeCentroid[0]-.5,g.edgeCentroid[1]-.5)*1.6),
    fragmentation:g.fragmentation,negativeSpace:clamp(feature(f,"quiet_share")),
    diagonal:Math.abs(Math.sin(radians(d.angle)*2))*d.confidence,
    contrast:clamp(feature(f,"lightness_contrast")),curvature:clamp(feature(f,"turn_gentle_share")+.5*feature(f,"turn_sharp_share")),
  };
}

export function analyzeCollage(raw,data) {
  const input=validateCollage(raw);
  const {width,height}=input.canvas;
  const anchors=input.layers.map((layer,index)=>{
    const fragment=data.fragments[layer.fragmentId];
    if(!fragment) throw new Error("No measured Phase 03 record for "+layer.fragmentId+".");
    const {centerX,centerY,scaleX,scaleY,angleDegrees,opacity}=layer.transform;
    const a=direction(histogram(fragment.features));
    const w=layer.crop.width*scaleX/width,d=layer.crop.height*scaleY/height;
    const chosen=layer.compositionReferenceId;
    const match=fragment.matches.find(hit=>hit.id===chosen)??fragment.matches[0];
    return {layer,fragment,index,u:centerX/width-.5,v:centerY/height-.5,w,d,angle:angleDegrees,
      direction:angleDegrees+a.angle,confidence:a.confidence,opacity,match,chosenReferenceId:chosen,
      ref:match?data.references[match.id]:null};
  });
  const cells=anchors.map(()=>0), pairCounts=new Map();
  let covered=0,shared=0;
  const columns=55,rows=39;
  for(let iy=0;iy<rows;iy++) for(let ix=0;ix<columns;ix++){
    const u=(ix+.5)/columns-.5,v=(iy+.5)/rows-.5;
    const hits=anchors.filter(a=>{
      const dx=u-a.u,dz=v-a.v,theta=radians(a.angle);
      return a.opacity>.02&&Math.abs(dx*Math.cos(theta)+dz*Math.sin(theta)*height/width)<=a.w/2
        &&Math.abs(-dx*Math.sin(theta)*width/height+dz*Math.cos(theta))<=a.d/2;
    });
    if(hits.length) covered++;
    if(hits.length>1) shared++;
    for(const a of hits) cells[a.index]++;
    for(let i=0;i<hits.length;i++)for(let j=i+1;j<hits.length;j++){
      const key=hits[i].index+":"+hits[j].index;
      pairCounts.set(key,(pairCounts.get(key)??0)+1);
    }
  }
  const pairs=[...pairCounts.entries()].map(([key,n])=>{
    const [a,b]=key.split(":").map(Number);
    return {a:anchors[a].layer.instanceId,b:anchors[b].layer.instanceId,
      share:n/Math.max(1,Math.min(cells[a],cells[b]))};
  });
  const total=cells.reduce((a,b)=>a+b,0);
  const centroid=[0,1].map(axis=>total?anchors.reduce((sum,a,i)=>sum+(axis===0?a.u:a.v)*cells[i],0)/total:0);
  const vector=anchors.reduce((state,a,i)=>{
    const w=Math.max(1,cells[i])*Math.max(.13,a.confidence);
    return [state[0]+Math.cos(radians(a.direction)*2)*w,state[1]+Math.sin(radians(a.direction)*2)*w,state[2]+w];
  },[0,0,0]);
  const angle=Math.atan2(vector[1],vector[0])*90/Math.PI;
  const score=feature(anchors[0].fragment.features,"lightness_contrast");
  const localFeatures=anchors.map(a=>a.fragment.features);
  const collage={
    axis:angle,direction:clamp(Math.hypot(vector[0],vector[1])/vector[2]),
    proportion:mean(anchors.map(a=>a.w*width/(a.d*height))),
    overlap:covered?shared/covered:0,hierarchy:total?clamp(Math.max(...cells)/total):0,
    repetition:clamp(mean(localFeatures.map(f=>(Math.abs(feature(f,"repeat_x"))+Math.abs(feature(f,"repeat_y")))/2))),
    density:covered/(columns*rows),densityGradient:clamp(Math.abs(mean(anchors.map(a=>a.v)))*3),
    centrality:clamp(1-Math.hypot(...centroid)*2),fragmentation:clamp(anchors.length/10),
    negativeSpace:1-covered/(columns*rows),diagonal:Math.abs(Math.sin(radians(angle)*2)),
    contrast:clamp(mean(localFeatures.map(f=>feature(f,"lightness_contrast")||0))||score),
    curvature:clamp(mean(localFeatures.map(f=>feature(f,"turn_gentle_share")+.5*feature(f,"turn_sharp_share")))),
  };
  const choices=new Map();
  for(const a of anchors) {
    const known=new Map(a.fragment.matches.map(hit=>[hit.id,hit]));
    if(a.chosenReferenceId&&data.references[a.chosenReferenceId]&&!known.has(a.chosenReferenceId)){
      known.set(a.chosenReferenceId,{id:a.chosenReferenceId,distance:null,eligible:null});
    }
    for(const [id,hit] of known) {
      const item=choices.get(id)??{id,assigned:0,distances:[],coverage:[]};
      item.assigned+=+(id===(a.chosenReferenceId??a.match?.id));
      if(Number.isFinite(hit.distance)) item.distances.push(hit.distance);
      if(Number.isFinite(hit.coverage)) item.coverage.push(hit.coverage);
      choices.set(id,item);
    }
    if(a.chosenReferenceId&&data.references[a.chosenReferenceId]) a.ref=data.references[a.chosenReferenceId];
  }
  const candidates=[...choices.values()].map(item=>({...item,distance:item.distances.length?mean(item.distances):null}))
    .sort((a,b)=>b.assigned-a.assigned||(a.distance??Infinity)-(b.distance??Infinity)||a.id.localeCompare(b.id));
  return {input,anchors,collage,centroid,pairs,candidates};
}

export function resolveFeatures(analysis,focus,blend) {
  const focused=focus?analysis.candidates.find(row=>row.id===focus):null;
  const reference=focused?blend.data.references[focus]:null;
  const coll=analysis.collage;
  return analysis.anchors.map(anchor=>{
    const ref=reference??anchor.ref;
    const r=ref?summarizeReference(ref):null;
    const c=blend.collageInfluence/Math.max(.001,blend.collageInfluence+(r?blend.referenceInfluence:0));
    const combine=(key)=>r&&r[key]!==null
      ?coll[key]*c+r[key]*(1-c):coll[key];
    const offset=r?(((r.axis-anchor.direction+90)%180+180)%180)-90:0;
    const signal=Object.fromEntries(Object.keys(coll).map(key=>[key,combine(key)]));
    return {...anchor,ref,signal:{...signal,axis:anchor.direction+offset*(1-c)},
      source:{layerId:anchor.layer.instanceId,fragmentId:anchor.layer.fragmentId,referenceId:ref?.id??null,
        referenceDistance:ref?anchor.fragment.matches.find(hit=>hit.id===ref.id)?.distance??null:null}};
  });
}
