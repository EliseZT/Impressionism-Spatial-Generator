import {clamp,radians} from "./composition-analysis.mjs";
import {sizeBounds} from "./depth-mapping.mjs";
import {mixAxis} from "./collage-relations.mjs";
import {deterministic} from "./hybrid-generators.mjs";

const distance=(a,b)=>Math.hypot(...b.map((x,i)=>x-a[i]));
const midpoint=(a,b)=>a.map((x,i)=>(x+b[i])/2);

export function planReferenceSpace(composition,settings,extraVoids){
  const {primary,secondary}=composition.spatialPrototype,options=composition.parameters,span=settings.globals.span;
  const topology=primary.id,sourceById=new Map(composition.modules.map(m=>[m.layerId,m]));
  const empty={nodes:[],segments:[],levels:[],zones:[],topology,layerMode:options.layerMode,regions:[]};
  if(!composition.nodes.length)return {skeleton:empty,elements:[],voids:[],relationships:[]};
  const mode=options.layerMode==="automatic"?primary.layerMode:options.layerMode;
  const guides=extraVoids.find(zone=>zone.id==="walkway");
  const cut=guides?.half[0]??1.2,head=guides?guides.half[1]*2:2.4;
  const high=head+.70,step=(.69+options.vertical*.78)*(.66+settings.globals.volumetricInfluence*.60);
  const site=composition.axes.origin.map(n=>n*span),angle=radians(composition.axes.dominant);
  const direction=[Math.cos(angle),Math.sin(angle)],normal=[-direction[1],direction[0]];
  const project=(u,v,y)=>[site[0]+direction[0]*u+normal[0]*v,y,site[1]+direction[1]*u+normal[1]*v];
  const groundSide=(x,offset=.35)=>Math.sign(x||1)*Math.max(Math.abs(x),cut+offset);
  const projectionScale={Plan:.48,Section:.78,Elevation:1.2,"Spatial Projection":1.08,"Hybrid Projection":1};
  const yAxisMode=projectionScale[settings.projection]??1;
  const poseDepth=(mode==="depth"||mode==="hybrid"||mode==="nested")?options.depth:0;
  const poseHeight=(mode==="height"||mode==="hybrid")?options.vertical:mode==="nested"?.14:0;
  const num=composition.nodes.length;
  const elements=[],nodes=[],segments=[],relationships=[];
  const anchorById=new Map();
  const hiddenLinks=new Set();
  const boundNode=(id,point,role,sourceIds)=>({id,point,role,sourceIds});
  const addNode=(id,point,role,sourceIds)=>{
    const node=boundNode(id,point,role,sourceIds);nodes.push(node);return node;
  };

  function source(ids){
    const records=ids.map(id=>sourceById.get(id)).filter(Boolean);
    const first=records[0];
    return {layerId:first?.layerId??null,fragmentId:first?.fragmentId??null,referenceId:first?.referenceId??null,
      moduleIds:records.map(m=>m.id),sourceLayerIds:records.map(m=>m.layerId),
      referenceIds:[...new Set(records.map(m=>m.referenceId).filter(Boolean))]};
  }
  function body(id,kind,position,rotation,scale,ids,tier,from,to,detail={}){
    const element={id,kind,position,rotation,scale,curvature:detail.curvature??.42,variant:detail.variant??0,
      frame:primary.title,source:source(ids),trace:[{id:detail.rule??topology,priority:"reference grammar"}],locked:false,
      composition:{tier,nodeId:ids[0],skeletonNodes:[from?.id,to?.id].filter(Boolean),prototypeId:topology,
        unifiedIds:ids.map(key=>"unified/"+key),...detail}};
    elements.push(element);return element;
  }
  function beam(id,a,b,width,ids,tier="secondary",detail={}){
    const [dx,dy,dz]=b.point.map((v,i)=>v-a.point[i]),length=Math.hypot(dx,dy,dz);
    if(length<.06)return null;
    const yaw=-Math.atan2(dz,dx)*180/Math.PI,pitch=Math.atan2(dy,Math.hypot(dx,dz))*180/Math.PI;
    const element=body(id,"Line",midpoint(a.point,b.point),[0,yaw,pitch],[length+.042,width,width],ids,tier,a,b,detail);
    segments.push({id,from:a.id,to:b.id,memberId:element.id,sourceIds:ids});
    return element;
  }
  const ids=composition.nodes.map(n=>n.id),dominant=composition.nodes.find(n=>n.role==="dominant")??composition.nodes[0];
  const leadIds=[dominant.id,...ids.filter(id=>id!==dominant.id)];
  const amplitude=.45+.55*options.prototypeInfluence;
  const width=(.15+options.hierarchy*.22)*(span/16)**.55*(.74+.26*amplitude);
  const depthAxes=settings.globals.planarInfluence;
  const root=composition.voidRegion?.center.map(n=>n*span)??site;
  const radius=clamp(span*(.17+options.void*.07+amplitude*.014),1.95,6.3);
  const presetQuiet=topology==="P08"?{centre:[root[0]*.44+site[0]*.56,root[1]*.44+site[1]*.56],
    half:[Math.max(.54,radius*.34),Math.max(.54,radius*.34)]}:composition.voidRegion?
    {centre:root,half:composition.voidRegion.size.map(n=>n*span/2)}:null;
  for(const node of composition.nodes){
    const rank=node.level/Math.max(1,num-1);
    let [x,z]=node.center.map(n=>n*span);
    let low=1.09+node.opacity*.29+poseHeight*rank*step*yAxisMode;
    const u=(x-site[0])*direction[0]+(z-site[1])*direction[1];
    const v=(x-site[0])*normal[0]+(z-site[1])*normal[1];
    const pull=v*(1-depthAxes)*.18;
    x-=normal[0]*pull;z-=normal[1]*pull;
    const depthShift=(rank-.5)*span*.115*poseDepth;
    z+=depthShift;
    if(mode==="nested"){x=site[0]+(x-site[0])*(1-.23*rank*poseDepth);z=site[1]+(z-site[1])*(1-.23*rank*poseDepth);}
    if(topology==="P06"){
      const bay=span*.205,k=(.30+.55*options.integration)*amplitude*depthAxes;
      const snapped=project(Math.round(u/bay)*bay,Math.round(v/bay)*bay,low);
      x=x*(1-k)+snapped[0]*k;z=z*(1-k)+snapped[2]*k;
      const ordinal=poseHeight>0?rank:clamp(node.center[1]/composition.features.canvas.aspect+.5);
      low=.95+Math.round(ordinal*2)*step*.72*yAxisMode;
    }
    if(topology==="P04")low=1.10+rank*step*2.28*yAxisMode+poseHeight*rank*.40;
    const shape=sourceById.get(node.id),s=node.size.map(n=>n*span);
    const w=clamp(s[0],.42,span*.42),d=clamp(s[1],.35,span*.28);
    const panel=node.role==="dominant"?(topology==="P04"?"upright":"deck"):
      shape.character==="frame"||shape.character==="polygon"?"upright":shape.curvature>.54?"sweep":"deck";
    const axis=node.lane==="dominant"?composition.axes.dominant:composition.axes.secondary;
    const yaw=-mixAxis(node.angle,axis,(1-depthAxes)*.21)+(topology==="P04"?rank*(9+30*options.rotation)*amplitude:0);
    const kind=panel==="sweep"?"Curve":node.kind==="Point"&&node.role==="accent"?"Volume":"Plane";
    const thickness=.14+node.opacity*.15;
    const scale=panel==="upright"?[w,thickness,clamp(d,.62,3.35)]:
      kind==="Curve"?[w,.33,d*.61]:[w,thickness,node.kind==="Line"?Math.min(d,.56):d];
    const tilt=settings.projection==="Section"?22:settings.projection==="Spatial Projection"?13:0;
    const rotation=[panel==="upright"?90:panel==="sweep"?12+options.local*16+tilt*.36:tilt,yaw,0];
    const extent=sizeBounds({scale,rotation});
    x=groundSide(x,extent[0]+.13);
    if(presetQuiet&&low-extent[1]<head&&Math.abs(z-presetQuiet.centre[1])<presetQuiet.half[1]+extent[2]&&
      Math.abs(x-presetQuiet.centre[0])<presetQuiet.half[0]+extent[0]+.05){
      const side=Math.sign(x)||1;
      x=groundSide(presetQuiet.centre[0]+side*(presetQuiet.half[0]+extent[0]+.15),extent[0]+.13);
    }
    const landing=addNode("anchor/"+node.id,[x,Math.max(extent[1]+.08,low),z],"module",[node.id]);
    const top=addNode("level/"+node.id,[x,Math.max(high,landing.point[1]+.61),z],"support",[node.id]);
    const foot=addNode("base/"+node.id,[x,.07,z],"support",[node.id]);
    anchorById.set(node.id,{node,landing,top,foot});
    body("module/"+node.id,kind,[...landing.point],rotation,scale,[node.id],node.role==="dominant"?"primary":"secondary",landing,null,
      {rule:"local "+shape.character,localGeometryIds:shape.protectedGeometry,primitive:"primary"});
    beam("post/"+node.id,foot,top,width*(node.role==="dominant"?1:.76),[node.id],node.role==="dominant"?"primary":"secondary",
      {rule:"shared support",primitive:"support"});
  }

  const modulePoints=[...anchorById.values()].map(entry=>entry.top.point);
  const uValues=modulePoints.map(p=>(p[0]-site[0])*direction[0]+(p[2]-site[1])*direction[1]);
  const vValues=modulePoints.map(p=>(p[0]-site[0])*normal[0]+(p[2]-site[1])*normal[1]);
  const uMin=Math.min(-span*.14,...uValues),uMax=Math.max(span*.14,...uValues);
  const vMin=Math.min(-span*.115,...vValues),vMax=Math.max(span*.115,...vValues);
  const height=high+step*.28;
  const hubs=[],additionalVoids=[];
  function hub(id,p){const h=addNode("spine/"+id,p,"primary",leadIds);hubs.push(h);return h;}
  function chain(points,{closed=false,tier="primary",w=width}={}){
    for(let i=1;i<points.length+(closed?1:0);i++){
      const a=points[i-1],b=points[i%points.length];
      beam("frame/"+a.id+"/"+b.id,a,b,w,leadIds,tier,{rule:topology+" common frame"});
    }
  }

  if(topology==="P01"){
    const left=hub("left",project(uMin-.4,0,height)),joint=hub("joint",project(meanPair(uMin,uMax),0,height));
    const right=hub("right",project(uMax+.4,0,height));
    chain([left,joint,right]);
    chain([hub("front",project(meanPair(uMin,uMax),vMin,height)),joint,hub("back",project(meanPair(uMin,uMax),vMax,height))],{w:width*.76});
  }
  if(topology==="P02"){
    const u=Math.max(1.8,(uMax-uMin)*(.28+.13*amplitude)),v=Math.max(1.5,(vMax-vMin)*(.30+.13*amplitude));
    const ring=[[-u,-v],[u,-v],[u,v],[-u,v]].map(([a,b],i)=>hub("portal-"+i,project(a,b,height+step*.35)));
    chain(ring,{closed:true});
    for(const [i,h] of ring.entries()){
      if(Math.abs(h.point[0])<=cut+.30)continue;
      beam("portal-leg/"+i,addNode("pier/"+i,[h.point[0],.06,h.point[2]],"support",leadIds),h,width*.93,leadIds,"primary");
    }
  }
  if(topology==="P04"){
    const main=anchorById.get(dominant.id),cx=groundSide(main.landing.point[0],1.0),cz=main.landing.point[2];
    const spine=Array.from({length:4},(_,i)=>hub("lift-"+i,[cx,high+i*step*.90,cz]));
    chain([addNode("core-foot",[cx,.06,cz],"support",leadIds),...spine],{w:width*1.3});
    const spiral=spine.map((h,i)=>{
      const t=angle+i*(.22+options.rotation*.52)*amplitude,len=span*(.14-.018*i);
      const tip=hub("turn-"+i,[cx+Math.cos(t)*len,h.point[1],cz+Math.sin(t)*len]);
      beam("cantilever/"+i,h,tip,width*.85,leadIds,"primary",{rule:"rotating level"});
      body("landing/"+i,"Plane",midpoint(h.point,tip.point),[0,-t*180/Math.PI,0],[len*.82,.14,.73],
        leadIds,"secondary",h,tip,{rule:"progressive level"});
      return tip;
    });
    chain(spiral,{tier:"secondary",w:width*.60});
  }
  if(topology==="P06"){
    const bay=span*.205,rows=[-bay*.5,bay*.5];
    const grid=rows.map((v,j)=>[-bay,0,bay].map((u,i)=>hub("bay-"+j+"-"+i,project(u,v,height+(j?step*.4:0)))));
    grid.forEach(row=>chain(row));
    for(let i=0;i<3;i++){
      chain([grid[0][i],grid[1][i]],{w:width*.78});
      if(i!==1&&settings.globals.complexity>.4){
        const [a,b]=[grid[0][i],grid[1][i]];
        body("bay-platform/"+i,"Plane",midpoint(a.point,b.point),[0,-angle*180/Math.PI,0],
          [bay*.58,.18,bay],leadIds,"secondary",a,b,{rule:"selected bay occupancy"});
      }
    }
  }
  if(topology==="P08"){
    const centre=presetQuiet.centre,r=radius;
    const count=12+Math.round(options.repetition*4),start=angle-.24;
    const ring=Array.from({length:count},(_,i)=>{
      const t=start+i*2*Math.PI/count;
      return hub("ring-"+i,[centre[0]+Math.cos(t)*r,height+Math.sin(t)*step*.23,centre[1]+Math.sin(t)*r]);
    });
    for(let i=0;i<ring.length;i++){
      if(i===1||i===1+Math.floor(count/2))continue;
      chain([ring[i],ring[(i+1)%ring.length]]);
    }
    for(let i=0;i<ring.length;i+=4){
      const h=ring[i];
      if(Math.abs(h.point[0])>cut+.38)
        beam("radial-leg/"+i,addNode("ring-foot/"+i,[h.point[0],.06,h.point[2]],"support",leadIds),h,width*.78,leadIds);
    }
    const half=Math.max(.54,r*.34);
    additionalVoids.push(zone("courtyard",centre,half,half,head));
  }

  for(const [i,{node,landing,top}] of [...anchorById.values()].entries()){
    const [nearest]=[...hubs].sort((a,b)=>distance(a.point,top.point)-distance(b.point,top.point));
    if(nearest){
      const owners=[...new Set([node.id,...nearest.sourceIds.slice(0,1)])];
      beam("attach/"+node.id,top,nearest,width*(.30+.50*options.connection),owners,"secondary",{rule:"attachment"});
    }
    const local=sourceById.get(node.id);
    const useSecondary=secondary&&i>0&&i<=Math.max(1,Math.floor(num*.38));
    if(useSecondary&&["P01","P02","P04"].includes(secondary.id)){
      const theta=radians(node.angle+(secondary.id==="P01"?90:25));
      const extension=span*.055*(.7+.3*amplitude);
      const vector=[Math.cos(theta)*extension,secondary.id==="P04"?.43:0,Math.sin(theta)*extension];
      const tip=addNode("secondary/"+node.id,top.point.map((p,j)=>p+vector[j]),"detail",[node.id]);
      beam("local-extension/"+node.id,top,tip,width*.54,[node.id],"accent",{rule:"local secondary "+secondary.id,
        secondaryPrototypeId:secondary.id});
      if(secondary.id==="P02"){
        const plus=addNode("secondary-return/"+node.id,[tip.point[0],tip.point[1]+.50,tip.point[2]],"detail",[node.id]);
        beam("local-return/"+node.id,tip,plus,width*.53,[node.id],"accent",{rule:"local open frame",secondaryPrototypeId:"P02"});
      }
    }
    const detailBudget=Math.min(4,Math.round(settings.globals.complexity*2+options.local+options.repetition));
    const repeat=useSecondary&&secondary.id==="P06"||local.localPrototype==="repeated bay";
    const curve=useSecondary&&secondary.id==="P08"||local.localPrototype==="curved rib";
    const optional=local.geometry.filter(s=>s.priority!=="essential");
    const variation=deterministic(settings.seed,node.id);
    if((node.focal||node.role==="accent")&&settings.globals.complexity>.15){
      body("joint/"+node.id,"Point",[top.point[0],top.point[1]+.15,top.point[2]],[0,0,0],
        [.30,.30,.30],[node.id],"accent",top,null,{rule:"local focal point"});
    }
    if(!repeat&&!curve&&optional.length===0)continue;
    const spacing=.29+.18*(1-options.repetition);
    if(detailBudget>0){
      const end=addNode("rhythm-support/"+node.id,[top.point[0],top.point[1]+.15+(detailBudget-1)*spacing,top.point[2]],"detail",[node.id]);
      beam("rhythm-post/"+node.id,top,end,width*.49,[node.id],"accent",{rule:"detail support"});
    }
    for(let k=0;k<detailBudget;k++){
      const sign=Math.sign(landing.point[0])||1;
      const level=top.point[1]+.15+k*spacing+(variation()-.5)*options.randomness*.14;
      const w=clamp(node.size[0]*span*.60,.55,2.8)*(1-k*.11);
      const footprint=[landing.point[0]+sign*.07,level,landing.point[2]];
      const trace=optional[k%Math.max(1,optional.length)];
      body("rhythm/"+node.id+"/"+k,curve?"Curve":"Line",footprint,
        [0,-node.angle+(variation()-.5)*options.randomness*12,curve?8:0],
        [w,.10+k*.012,curve?Math.min(.75,w*.36):.12],[node.id],"accent",top,null,
        {rule:curve?"local rib":"rhythmic detail",localGeometryIds:trace?[trace.id]:[],secondaryPrototypeId:useSecondary?secondary.id:null});
    }
  }
  for(const edge of composition.links){
    const a=anchorById.get(edge.a),b=anchorById.get(edge.b);
    if(!a||!b)continue;
    const type=edge.originalType;
    if((type==="overlap"||type==="containment")&&options.connection>.14){
      const centre=midpoint(a.top.point,b.top.point);
      const [back,front]=edge.front===a.node.id?[b,a]:[a,b];
      const separation=mode==="depth"?[0,.26,.48*poseDepth]:mode==="nested"?[.35,.35,0]:[0,.52+poseHeight*.70,0];
      const under=addNode("overlap-low/"+edge.id,centre,"junction",[edge.back,edge.front]);
      const over=addNode("overlap-high/"+edge.id,centre.map((n,i)=>n+separation[i]),"junction",[edge.front,edge.back]);
      const members=[
        beam("relation/"+edge.id+"/back",back.top,under,width*.68,[edge.back,edge.front],"secondary",{rule:"source overlap"}),
        beam("relation/"+edge.id+"/front",front.top,over,width*.60,[edge.front,edge.back],"secondary",{rule:type==="containment"?"nested layer":"superposed layer"}),
        beam("relation/"+edge.id+"/joint",under,over,width*.63,[edge.front,edge.back],"secondary",{rule:"layer transition"}),
      ].filter(Boolean);
      relationships.push({id:edge.id,type:type==="containment"?"nesting":"superposition",front:edge.front,back:edge.back,
        sourceIds:[edge.a,edge.b],memberIds:members.map(n=>n.id)});
    }else if(type==="adjacency"&&distance(a.top.point,b.top.point)<span*.36&&options.connection>.30){
      const member=beam("relation/"+edge.id,a.top,b.top,width*.66,[edge.a,edge.b],"secondary",{rule:"adjacent module bridge",bridge:true});
      if(member){member.bridge=true;relationships.push({id:edge.id,type:"bridge",sourceIds:[edge.a,edge.b],memberIds:[member.id]});}
    }else hiddenLinks.add(edge.id);
  }
  const region=composition.voidRegion;
  if(region&&topology!=="P08")additionalVoids.push(zone(region.id,root,region.size[0]*span*.5,region.size[1]*span*.5,head));
  const regions=[...anchorById].map(([id,a])=>({sourceId:id,anchorId:a.landing.id,centre:a.landing.point}));
  const levels=[0,...new Set(nodes.map(node=>Math.round(node.point[1]*100)/100))].sort((a,b)=>a-b);
  relationships.push(...[...hiddenLinks].map(id=>({id,type:"shared gap",memberIds:[]})));
  return {elements,voids:additionalVoids,relationships,skeleton:{topology,layerMode:mode,nodes,segments,levels,regions,
    axes:{dominant:composition.axes.dominant,secondary:composition.axes.secondary},zones:additionalVoids}};
}

function meanPair(a,b){return (a+b)/2;}
function zone(id,centre,x,z,height){
  return {id,kind:"Void",position:[centre[0],0,centre[1]],rotation:[0,0,0],scale:[x*2,height,z*2],
    half:[x,height/2,z],trace:[{id:"verticalVoid",priority:"hard constraint",feature:"shared quiet region"}]};
}
