import {clamp,radians,summarizeReference} from "./composition-analysis.mjs";

export const interpretations={
  faithful:{label:"Collage-led",axisBlend:.16,alignment:.26,regularity:.16},
  balanced:{label:"Balanced",axisBlend:.34,alignment:.46,regularity:.31},
  prototype:{label:"Prototype-led",axisBlend:.56,alignment:.68,regularity:.52},
};
const average=values=>values.length?values.reduce((a,b)=>a+b,0)/values.length:0;
const axisDelta=(a,b)=>(((b-a+90)%180+180)%180)-90;
const mixAxis=(a,b,t)=>a+axisDelta(a,b)*t;
const magnitude=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const bearing=(a,b)=>Math.atan2(b[1]-a[1],b[0]-a[0])*180/Math.PI;
const pairKey=(a,b)=>JSON.stringify([a,b].sort());

function weightedCentre(nodes){
  const total=nodes.reduce((sum,node)=>sum+node.mass,0)||1;
  return [0,1].map(i=>nodes.reduce((sum,node)=>sum+node.center[i]*node.mass,0)/total);
}

function referenceAxes(reference,signal){
  const directions=new Array(12).fill(0),aspect=reference.geometry.aspect;
  for(const path of reference.geometry.paths)for(let i=1;i<path.length;i++){
    const dx=(path[i][0]-path[i-1][0])*aspect,dy=path[i][1]-path[i-1][1];
    const length=Math.hypot(dx,dy);
    if(length<.014)continue;
    const angle=((Math.atan2(dy,dx)*180/Math.PI)%180+180)%180;
    directions[Math.floor(angle/15)]+=length**1.5;
  }
  const order=directions.map((weight,index)=>({weight,axis:index*15+7.5})).sort((a,b)=>b.weight-a.weight);
  if(!(order[0]?.weight>0))return {axis:signal.axis,secondary:signal.axis+90};
  const cross=order.find(row=>row.weight>0&&Math.abs(axisDelta(order[0].axis,row.axis))>=48);
  return {axis:mixAxis(signal.axis,order[0].axis,.62),secondary:cross?.axis??order[0].axis+90};
}

export function extractVisualFeatures(analysis){
  const {width,height}=analysis.input.canvas,aspect=height/width;
  const elements=analysis.anchors.map(a=>{
    const signals=a.fragment.features,center=[a.u,a.v*aspect],size=[a.w,a.d*aspect];
    return {id:a.layer.instanceId,fragmentId:a.layer.fragmentId,center,size,rotation:a.angle,
      orientation:a.direction,confidence:a.confidence,opacity:a.opacity,stacking:a.layer.zIndex,
      mass:Math.sqrt(size[0]*size[1])*a.opacity*(.78+.22*clamp(signals.lightness_contrast??0)),
      curvature:clamp((signals.turn_gentle_share??0)+.5*(signals.turn_sharp_share??0)),crop:a.layer.crop,
      transform:{...a.layer.transform}};
  });
  const visible=elements.filter(node=>node.opacity>.02),centroid=weightedCentre(visible);
  const cov=visible.reduce(([xx,xy,yy],node)=>{
    const [x,y]=node.center.map((value,i)=>value-centroid[i]);
    return [xx+x*x*node.mass,xy+x*y*node.mass,yy+y*y*node.mass];
  },[0,0,0]);
  const axisConfidence=Math.hypot(cov[0]-cov[2],2*cov[1])/Math.max(.000001,cov[0]+cov[2]);
  const layoutAxis=Math.atan2(2*cov[1],cov[0]-cov[2])*90/Math.PI;
  const axis=mixAxis(analysis.collage.axis,layoutAxis,visible.length>1?axisConfidence*.68:0);
  return {canvas:{width,height,aspect},elements,overlaps:analysis.pairs,centroid,layoutAxis,axis,axisConfidence,summary:analysis.collage};
}

export function rankPrototypes(features,analysis,data){
  const cfg=features.summary;
  return analysis.candidates.filter(row=>data.references[row.id]).map(row=>{
    const ref=data.references[row.id],signal=summarizeReference(ref);
    const {axis,secondary}=referenceAxes(ref,signal);
    const differences={
      direction:Math.abs(axisDelta(features.axis,axis))/90,
      proportion:clamp(Math.abs(Math.log2(Math.max(.05,cfg.proportion)/signal.proportion))/3),
      repetition:Math.abs(cfg.repetition-signal.repetition),
      density:Math.abs(cfg.density-signal.density),
      negativeSpace:Math.abs(cfg.negativeSpace-signal.negativeSpace),
    };
    const structuralDistance=.42*differences.direction+.16*differences.proportion+
      .14*(differences.repetition+differences.density+differences.negativeSpace);
    const rankDistance=structuralDistance*.70+(row.distance==null ? .5 : clamp(row.distance))*.22+
      (1-row.assigned/analysis.anchors.length)*.08;
    return {id:row.id,title:ref.title,artist:ref.artist,axis,secondary,proportion:signal.proportion,
      structuralDistance,recordedDistance:row.distance,recordedCount:row.distances.length,
      assignedCount:row.assigned,rankDistance,differences};
  }).sort((a,b)=>a.rankDistance-b.rankDistance||a.id.localeCompare(b.id));
}

function buildSkeleton(features,prototype,params){
  const visibles=features.elements.filter(node=>node.opacity>.02);
  const ranked=[...visibles].sort((a,b)=>b.mass-a.mass||a.stacking-b.stacking);
  const primary=ranked[0];
  const axis=mixAxis(features.axis,prototype?.axis??features.axis,params.axisBlend);
  const candidates=visibles.filter(node=>Math.abs(axisDelta(axis,node.orientation))>=39);
  const sourceCross=candidates.sort((a,b)=>b.mass-a.mass)[0]?.orientation??axis+90;
  const refinedCross=mixAxis(sourceCross,prototype?.secondary??axis+90,params.axisBlend);
  const separation=axisDelta(axis,refinedCross);
  const secondary=axis+(Math.sign(separation)||1)*clamp(Math.abs(separation),45,90);
  const opposite=primary?ranked.slice(1).sort((a,b)=>b.mass*magnitude(primary.center,b.center)-a.mass*magnitude(primary.center,a.center))[0]:null;
  const nodes=visibles.map(node=>{
    const role=node===primary?"dominant":node===opposite?"counterweight":node.mass<(primary?.mass??0)*.34?"accent":"secondary";
    const lane=role==="dominant"||Math.abs(axisDelta(node.orientation,axis))<=Math.abs(axisDelta(node.orientation,secondary))?"dominant":"secondary";
    const target=lane==="dominant"?axis:secondary;
    const theta=radians(target),normal=[-Math.sin(theta),Math.cos(theta)];
    const offset=node.center.reduce((sum,value,i)=>sum+(value-features.centroid[i])*normal[i],0);
    const shift=clamp(offset*params.alignment*.28,-.045,.045);
    return {...node,role,lane,sourceCenter:node.center,center:node.center.map((value,i)=>value-shift*normal[i]),
      angle:mixAxis(node.orientation,target,params.alignment),level:node.stacking,
      authority:node.mass/Math.max(.00001,primary?.mass??0)};
  });
  const contacts=new Map(features.overlaps.map(edge=>[pairKey(edge.a,edge.b),edge.share]));
  const links=[];
  for(let i=0;i<nodes.length;i++)for(let j=i+1;j<nodes.length;j++){
    const a=nodes[i],b=nodes[j],overlap=contacts.get(pairKey(a.id,b.id))??0;
    if(overlap>.025)links.push({a:a.id,b:b.id,type:"intersection",sourceOverlap:overlap,
      priority:overlap,axis:bearing(a.center,b.center)});
  }
  for(const a of nodes){
    const b=nodes.filter(item=>item!==a).sort((p,q)=>magnitude(p.sourceCenter,a.sourceCenter)-magnitude(q.sourceCenter,a.sourceCenter))[0];
    if(b&&!links.some(row=>row.a===a.id&&row.b===b.id||row.a===b.id&&row.b===a.id)){
      links.push({a:a.id,b:b.id,type:"adjacency",sourceOverlap:0,priority:1-clamp(magnitude(a.center,b.center)),
        axis:bearing(a.center,b.center)});
    }
  }
  links.forEach((edge,i)=>{edge.id="relation-"+i;});
  return {axes:{origin:features.centroid,dominant:axis,secondary},nodes,links};
}

function inFootprint(point,node,angle=node.angle){
  const theta=radians(angle),x=point[0]-node.center[0],y=point[1]-node.center[1];
  return Math.abs(x*Math.cos(theta)+y*Math.sin(theta))<=node.size[0]/2&&
    Math.abs(y*Math.cos(theta)-x*Math.sin(theta))<=node.size[1]/2;
}

function separatingShift(a,b){
  const basis=node=>{
    const t=radians(node.angle);
    return [[Math.cos(t),Math.sin(t)],[-Math.sin(t),Math.cos(t)]];
  };
  const directions=[basis(a),basis(b)],offset=a.center.map((value,i)=>value-b.center[i]);
  const dot=(p,q)=>p[0]*q[0]+p[1]*q[1];
  const projection=(node,axes,axis)=>axes.reduce((sum,unit,i)=>sum+node.size[i]*Math.abs(dot(unit,axis))/2,0);
  let best;
  for(const axis of directions.flat()){
    const along=dot(offset,axis);
    const overlap=projection(a,directions[0],axis)+projection(b,directions[1],axis)-Math.abs(along);
    if(overlap<=0)return null;
    if(!best||overlap<best.overlap)best={axis,overlap,sign:Math.sign(along)||1};
  }
  return best.axis.map(n=>n*(best.overlap+.002)*best.sign);
}

function abstractGeometry(skeleton,prototype,params){
  const nodes=skeleton.nodes.map(node=>{
    const authority=clamp(node.authority);
    const area=node.size[0]*node.size[1];
    const ratio=node.size[0]/node.size[1],target=ratio>=1?Math.max(1.12,prototype?.proportion??1.65):1/Math.max(1.12,prototype?.proportion??1.65);
    const regularized=Math.exp(Math.log(clamp(ratio,.10,10))*(1-params.regularity*.45)+Math.log(target)*params.regularity*.45);
    const factor=node.role==="dominant"?1.12:node.role==="accent"?.76:.93;
    const kind=node.role==="accent"?"Point":regularized>3.5?"Line":
      node.curvature>.62&&node.role==="secondary"?"Surface":node.role==="counterweight"&&regularized>.58&&regularized<1.65?"Volume":"Plane";
    return {...node,kind,size:[clamp(Math.sqrt(area*regularized)*factor,.024,.62),clamp(Math.sqrt(area/regularized)*factor,.024,.62)],
      authority};
  });
  // Reduce unplanned contacts with small lateral adjustments. Confirm the outcome separately.
  const known=new Set(skeleton.links.filter(link=>link.type==="intersection").map(link=>pairKey(link.a,link.b)));
  const byPriority=[...nodes].sort((a,b)=>b.authority-a.authority);
  for(let pass=0;pass<3;pass++)for(let i=1;i<byPriority.length;i++){
    const node=byPriority[i];
    for(const other of byPriority.slice(0,i)){
      if(known.has(pairKey(node.id,other.id)))continue;
      const shift=separatingShift(node,other);
      if(shift)node.center=node.center.map((value,j)=>clamp(value+shift[j],node.sourceCenter[j]-.062,node.sourceCenter[j]+.062));
    }
  }
  return nodes;
}

function raster(features,nodes){
  const columns=45,rows=35,aspect=features.canvas.aspect;
  const pairs=new Map(),hits=new Map(nodes.map(node=>[node.id,0]));
  let space=0;
  for(let i=0;i<columns;i++)for(let j=0;j<rows;j++){
    const point=[(i+.5)/columns-.5,((j+.5)/rows-.5)*aspect];
    const here=nodes.filter(node=>inFootprint(point,node));
    if(!here.length)space++;
    for(const node of here)hits.set(node.id,hits.get(node.id)+1);
    for(let a=0;a<here.length;a++)for(let b=a+1;b<here.length;b++){
      const key=pairKey(here[a].id,here[b].id);
      pairs.set(key,(pairs.get(key)??0)+1);
    }
  }
  return {emptyShare:space/(columns*rows),pairs:[...pairs].filter(([,n])=>n>=3).map(([key,n])=>{
    const ids=JSON.parse(key);
    return {a:ids[0],b:ids[1],share:n/Math.max(1,Math.min(...ids.map(id=>hits.get(id))))};
  })};
}

export function reserveVoid(features,nodes){
  if(!nodes.length)return null;
  const aspect=features.canvas.aspect,center=features.centroid;
  const zones=[...nodes,...features.elements.filter(node=>node.opacity>.02).map(node=>({...node,angle:node.rotation}))];
  let best;
  for(let x=-.36;x<=.37;x+=.045)for(let z=-aspect*.36;z<=aspect*.371;z+=aspect*.060){
    let gap=Infinity;
    for(const node of zones){
      const theta=radians(node.angle),dx=x-node.center[0],dy=z-node.center[1];
      const u=Math.abs(dx*Math.cos(theta)+dy*Math.sin(theta))-node.size[0]/2;
      const v=Math.abs(dy*Math.cos(theta)-dx*Math.sin(theta))-node.size[1]/2;
      gap=Math.min(gap,Math.hypot(Math.max(0,u),Math.max(0,v)));
    }
    const half=Math.min(gap*.58,.105,.48-Math.abs(x),aspect*.48-Math.abs(z));
    const score=half-.13*magnitude([x,z],center);
    if(half>=.027&&(!best||score>best.score))best={center:[x,z],size:[half*2,half*2],score};
  }
  return best?{id:"composition-void",center:best.center,size:best.size}:null;
}

export function evaluate(features,nodes,links,voidRegion){
  const locations=new Map(nodes.map(node=>[node.id,node]));
  const result=raster(features,nodes),actual=new Map(result.pairs.map(edge=>[pairKey(edge.a,edge.b),edge.share]));
  const intended=links.filter(edge=>edge.type==="intersection");
  const neighbourhood=links.map(({a,b})=>{
    const p=locations.get(a),q=locations.get(b);
    const before=magnitude(p.sourceCenter,q.sourceCenter),after=magnitude(p.center,q.center);
    return 1-clamp(Math.abs(before-after)/Math.max(.08,before));
  });
  const turn=nodes.map(node=>1-Math.abs(axisDelta(node.orientation,node.angle))/90);
  const original=new Map(features.elements.map(node=>[node.id,node]));
  const proportions=nodes.map(node=>{
    const [w,d]=original.get(node.id).size;
    return 1-clamp(Math.abs(Math.log2((node.size[0]/node.size[1])/(w/d)))/3);
  });
  const hierarchy=nodes.map(node=>({...node,mass:Math.sqrt(node.size[0]*node.size[1])*node.opacity}))
    .sort((a,b)=>b.mass-a.mass);
  return {neighbourhoodRetention:neighbourhood.length?average(neighbourhood):null,
    directionRetention:turn.length?average(turn):null,proportionRetention:proportions.length?average(proportions):null,
    dominantRemainsLargest:hierarchy.length?hierarchy[0].role==="dominant":null,negativeSpace:result.emptyShare,
    reservedArea:voidRegion?voidRegion.size[0]*voidRegion.size[1]/features.canvas.aspect:0,
    balanceOffset:magnitude(weightedCentre(nodes),features.centroid),
    intentionalIntersections:intended.length,
    retainedIntersections:intended.filter(edge=>actual.has(pairKey(edge.a,edge.b))).length,
    newIntersections:result.pairs.filter(row=>!intended.some(edge=>edge.a===row.a&&edge.b===row.b||edge.a===row.b&&edge.b===row.a)).length,
    measuredIntersections:result.pairs};
}

export function translateComposition(analysis,data,{variant="balanced",referenceId=""}={},palette=new Map()){
  const features=extractVisualFeatures(analysis);
  for(const node of features.elements)node.paletteRGB=palette.get(node.id)??null;
  const matches=rankPrototypes(features,analysis,data),params=interpretations[variant]??interpretations.balanced;
  const prototype=matches.find(item=>item.id===referenceId)??matches[0]??null;
  const skeleton=buildSkeleton(features,prototype,params);
  const nodes=abstractGeometry(skeleton,prototype,params),voidRegion=reserveVoid(features,nodes);
  const hierarchy=Object.fromEntries(["dominant","counterweight","secondary","accent"].map(role=>[role,
    nodes.filter(node=>node.role===role).map(node=>node.id)]));
  const evaluation=evaluate(features,nodes,skeleton.links,voidRegion);
  return {schema:"inhabiting-perception.constructivist-composition/v1",
    curation:{variant:interpretations[variant]?variant:"balanced",referenceId:prototype?.id??null},features,
    prototypes:matches,axes:skeleton.axes,hierarchy,nodes,links:skeleton.links,voidRegion,evaluation};
}
