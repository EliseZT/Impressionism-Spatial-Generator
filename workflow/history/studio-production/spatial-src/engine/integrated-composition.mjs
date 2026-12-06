import {clamp,radians,summarizeReference} from "./composition-analysis.mjs";
import {extractVisualFeatures,rankPrototypes,reserveVoid,evaluate,interpretations} from "./constructivist.mjs";
import {axisDelta,collageGraph,hierarchyWeights,mixAxis,rankHierarchy,separation} from "./collage-relations.mjs";
import {prototypes,rankSpatial,translateDefaults} from "./spatial-precedents.mjs";

const mean=values=>values.length?values.reduce((a,b)=>a+b,0)/values.length:0;

function shapeFromPath(path,aspect,index){
  const points=path.map(([x,y])=>[(x-.5)*aspect,y-.5]);
  if(points.length<2)return null;
  const min=[0,1].map(i=>Math.min(...points.map(p=>p[i]))),max=[0,1].map(i=>Math.max(...points.map(p=>p[i])));
  const size=max.map((x,i)=>x-min[i]),center=min.map((x,i)=>(x+max[i])/2);
  const length=points.slice(1).reduce((sum,p,i)=>sum+separation(p,points[i]),0);
  if(length<.12)return null;
  const chord=separation(points[0],points.at(-1)),ratio=Math.max(...size)/Math.max(.01,Math.min(...size));
  const closed=chord<Math.max(.038,length*.085)&&points.length>=5;
  const radius=points.map(p=>separation(p,center)),radiusMean=mean(radius);
  const circular=closed&&ratio<1.6&&mean(radius.map(r=>Math.abs(r-radiusMean)))/Math.max(.001,radiusMean)<.24;
  const form=closed?(circular?"circle":ratio>3?"strip":points.length<=6?"polygon":"frame"):
    chord/length>.91?"line":points.length>=5?"arc":"strip";
  const longSegment=points.slice(1).map((p,i)=>({p,a:points[i],d:separation(p,points[i])})).sort((a,b)=>b.d-a.d)[0];
  const orientation=Math.atan2(longSegment.p[1]-longSegment.a[1],longSegment.p[0]-longSegment.a[0])*180/Math.PI;
  return {id:"trace-"+index,form,points,center,size,orientation,length,closed,anchors:[points[0],points.at(-1)]};
}

function localModule(anchor,node,match){
  const ref=anchor.ref,referenceId=ref?.id??null;
  const scored=ref?.geometry.paths.map((path,i)=>shapeFromPath(path,ref.geometry.aspect,i)).filter(Boolean)
    .sort((a,b)=>b.length-a.length)??[];
  const base=[];const kinds=new Set();
  for(const shape of scored){
    if(base.some(other=>separation(other.center,shape.center)<.03&&other.form===shape.form))continue;
    if(base.length>=4&&kinds.has(shape.form))continue;
    base.push(shape);kinds.add(shape.form);
    if(base.length>=7)break;
  }
  const geometry=base.map((shape,i)=>({...shape,priority:i===0?"essential":i<3?"adaptable":"optional"}));
  const signals=ref?summarizeReference(ref):null;
  const axis=match?.axis??signals?.axis??node.orientation-node.rotation;
  const secondary=match?.secondary??axis+90;
  const curvature=clamp((signals?.curvature??node.curvature)*.68+geometry.filter(p=>p.form==="arc"||p.form==="circle").length*.11);
  const repeated=signals?.repetition??0;
  const localVoid=geometry.find(p=>p.form==="frame"||p.form==="circle");
  return {id:"module/"+node.id,layerId:node.id,fragmentId:node.fragmentId,referenceId,
    referenceDistance:anchor.fragment.matches.find(row=>row.id===referenceId)?.distance??null,
    matchOrigin:!referenceId?"No reference":anchor.chosenReferenceId===referenceId?"Layer assignment":"Recorded per-fragment fallback",
    coordinateSystem:"Centred reference image coordinates with image aspect",axis,secondary,signals,geometry,
    localCenter:ref?.geometry.edgeCentroid??null,negativeSpace:localVoid?{center:localVoid.center,size:localVoid.size,origin:localVoid.id}:null,
    connections:geometry.slice(1).map(shape=>({a:geometry[0].id,b:shape.id,type:
      separation(geometry[0].center,shape.center)<.18?"adjacency":"separation"})),
    protectedGeometry:geometry.filter(s=>s.priority==="essential").map(s=>s.id),
    allowedTransformations:["bounded translation","rotation","proportional scale","simplify optional details"],
    character:geometry[0]?.form??"source footprint",curvature,repetition:repeated,
    localPrototype:curvature>.54?"curved rib":localVoid?"open frame":repeated>.43?"repeated bay":"planar or linear support"};
}

function retainedEdges(graph,ids){
  const active=graph.edges.filter(edge=>ids.has(edge.a)&&ids.has(edge.b));
  const links=active.filter(edge=>["overlap","containment"].includes(edge.type));
  for(const id of ids){
    const nearest=active.filter(edge=>edge.a===id||edge.b===id).sort((a,b)=>a.distance-b.distance)[0];
    if(nearest&&!links.includes(nearest))links.push(nearest);
  }
  return links.map((edge,i)=>({...edge,id:"relation-"+i,sourceOverlap:edge.overlap,
    type:edge.type==="overlap"?"intersection":edge.type,originalType:edge.type}));
}

export function integrateComposition(analysis,data,parameters={},palettes=new Map(),masks=new Map()){
  const options={...translateDefaults,...parameters,weights:{...hierarchyWeights,...parameters.weights},modules:parameters.modules??{}};
  const variant=interpretations[parameters.variant]?parameters.variant:"balanced";
  const interpretation=interpretations[variant],features=extractVisualFeatures(analysis);
  const graph=collageGraph(analysis,features,palettes,masks,options.overlap);
  const matches=rankPrototypes(features,analysis,data),ranks=rankHierarchy(graph,options);
  const rankById=new Map(ranks.map(node=>[node.id,node])),anchors=new Map(analysis.anchors.map(a=>[a.layer.instanceId,a]));
  const modules=graph.nodes.map(node=>localModule(anchors.get(node.id),node,matches.find(m=>m.id===anchors.get(node.id).ref?.id)));
  const moduleById=new Map(modules.map(module=>[module.layerId,module]));
  const total=ranks.reduce((sum,node)=>sum+node.dominance,0)||1;
  const focus=ranks.find(node=>node.role==="dominant"),lead=moduleById.get(focus?.id);
  const origin=[0,1].map(i=>ranks.reduce((sum,node)=>sum+node.center[i]*node.dominance,0)/total);
  const angle=mixAxis(features.axis,lead?lead.axis+(focus?.rotation??0):features.axis,interpretation.axisBlend*options.local*.75);
  const secondary=angle+clamp(Math.abs(axisDelta(angle,lead?lead.secondary+(focus?.rotation??0):angle+90)),43,90);
  const planarNodes=ranks.map(node=>{
    const module=moduleById.get(node.id),override=options.modules[node.id];
    const localAngle=mixAxis(node.orientation,module.axis+node.rotation,options.local*.45);
    const organized=options.integration*(1-options.orientation)*(.25+interpretation.alignment);
    const lane=Math.abs(axisDelta(localAngle,angle))<=Math.abs(axisDelta(localAngle,secondary))?"dominant":"secondary";
    const target=lane==="dominant"?angle:secondary;
    const t=radians(target),normal=[-Math.sin(t),Math.cos(t)];
    const off=node.center.reduce((s,num,i)=>s+(num-origin[i])*normal[i],0);
    const shift=clamp(off*.29*options.integration*(1-options.position),-.070,.070);
    const center=node.center.map((num,i)=>clamp(num-normal[i]*shift,-.61,.61));
    const authority=clamp(node.dominance/Math.max(.00001,focus?.dominance??0));
    const factor=clamp((.88+authority*.32*options.hierarchy)*Math.sqrt(node.importance),.53,1.55);
    const geometry=module.geometry[0],kind=geometry?.form==="line"||geometry?.form==="strip"?"Line":
      geometry?.form==="arc"||geometry?.form==="circle"?"Curve":node.role==="accent"?"Point":"Plane";
    const pose=override?.locked&&override.core?override.core:null;
    return {...node,id:node.id,moduleId:module.id,sourceCenter:node.center,center:pose?.center??center,
      size:pose?.size??node.size.map(v=>clamp(v*factor,.022,.72)),angle:pose?.angle??mixAxis(localAngle,target,organized),
      lane,authority,kind,level:node.stacking,role:node.role==="supporting"?"secondary":node.role};
  });
  const nodesById=new Map(planarNodes.map(node=>[node.id,node]));
  const links=retainedEdges(graph,new Set(nodesById.keys()));
  features.centroid=origin;
  features.overlaps=graph.edges.filter(edge=>edge.overlap>.02).map(edge=>({a:edge.a,b:edge.b,share:edge.overlap}));
  features.elements=graph.nodes;
  const voidRegion=reserveVoid(features,planarNodes);
  if(voidRegion)voidRegion.size=voidRegion.size.map(n=>n*(.62+.38*options.void));
  const activeModules=modules.filter(module=>nodesById.has(module.layerId));
  const vector={orthogonality:mean(planarNodes.map(node=>Math.abs(Math.cos(radians(node.angle-angle)*2)))),
    diagonal:Math.abs(Math.sin(radians(angle)*2)),curvature:mean(activeModules.map(module=>module.curvature)),
    centrality:clamp(1-2*Math.hypot(...origin)),repetition:mean(activeModules.map(module=>module.repetition)),
    layering:clamp(planarNodes.length*.095+mean(links.map(edge=>edge.overlap))*.60),void:features.summary.negativeSpace,
    connectivity:mean(ranks.map(node=>node.connectivity))};
  const ranked=rankSpatial(vector);
  const primary=prototypes[options.primary]??prototypes[ranked[0].id];
  const secondaryPrototype=options.secondary==="none"?null:
    (prototypes[options.secondary]??prototypes[ranked.find(item=>item.id!==primary.id).id]);
  const auxiliary=secondaryPrototype?.id===primary.id?null:secondaryPrototype??null;
  const hierarchy={dominant:focus?.id??null,supporting:ranks.filter(node=>node.role==="supporting").map(node=>node.id),
    accent:ranks.filter(node=>node.role==="accent").map(node=>node.id)};
  const mapping=modules.map(module=>{
    const node=nodesById.get(module.layerId),rank=rankById.get(module.layerId);
    return {...module,unifiedGeometryId:node?"unified/"+node.id:null,role:rank?.role??"hidden",dominance:rank?.dominance??0,
      influence:(rank?.dominance??0)/total,spatialRole:!node?"Hidden or outside canvas":rank.role==="dominant"?
        (primary.id==="P04"?"Vertical spine":"Shared structural frame"):rank.focal?"Local focal point":"Supporting bay",
      size:node?.size??null,orientation:node?.angle??null,spatialLayer:rank?.stacking??null,
      parent:focus?.id!==node?.id?focus?.id??null:null,links:links.filter(edge=>edge.a===module.layerId||edge.b===module.layerId).map(edge=>edge.id),
      voidConstraints:voidRegion?[voidRegion.id]:[]};
  });
  return {schema:"inhabiting-perception.constructivist-composition/v2",curation:{variant,referenceId:lead?.referenceId??null},
    axes:{origin,dominant:angle,secondary},features,relationshipGraph:graph,nodes:planarNodes,modules:mapping,links,hierarchy,voidRegion,
    prototypes:matches,spatialPrototype:{primary,secondary:auxiliary,localInfluence:auxiliary?.id?.length ? .3 : 0,
      ranking:ranked,featureVector:vector},parameters:options,evaluation:evaluate(features,planarNodes,links,voidRegion)};
}
