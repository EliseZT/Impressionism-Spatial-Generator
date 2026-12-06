import {clamp,radians} from "./composition-analysis.mjs";
import {mapDepth} from "./depth-mapping.mjs";

export const kinds=["Point","Line","Curve","Plane","Surface","Volume","Void"];
export const generatorNotes={
  Point:"Spherical markers and seeded point fields.",
  Line:"Straight beams in horizontal, vertical or inclined positions.",
  Curve:"Continuous swept paths with variable amplitude.",
  Plane:"Horizontal, upright or oblique plates.",
  Surface:"Warped spatial skins with adjustable curvature.",
  Volume:"Solid masses with independent dimensions and transforms.",
  Void:"Vertical exclusion zones that reserve empty space.",
};
const base={
  Point:[11,.33,.33,.33,0,.58],Line:[7,3.4,.13,.17,0,.62],Curve:[4,4.2,.20,2.2,.66,.55],
  Plane:[7,3.5,.18,2.15,0,.73],Surface:[3,4.25,.93,2.2,.70,.63],
  Volume:[5,1.35,1.15,1.25,0,.70],Void:[1,3.0,12,3.55,0,1],
};
export const defaultGenerators=Object.fromEntries(kinds.map(kind=>{
  const [count,x,y,z,curvature,density]=base[kind];
  return [kind,{enabled:true,count,dimensions:[x,y,z],offset:[0,0,0],rotation:[0,0,0],curvature,density}];
}));

export function deterministic(seed,key) {
  let s=seed>>>0;
  for(const char of key) s=Math.imul(s^char.charCodeAt(0),16777619)>>>0;
  return ()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};
}

export function candidates(anchors,settings) {
  const elements=[];
  const count=anchors.length;
  for(const kind of kinds.slice(0,-1)){
    const g=settings.generators[kind];
    if(!g.enabled) continue;
    const quantity=Math.max(1,Math.round(g.count*(.55+.65*settings.complexity)));
    for(let i=0;i<quantity;i++){
      const anchor=anchors[i%count], repeat=Math.floor(i/count), rank=anchor.index/Math.max(1,count-1);
      const id=kind.toLowerCase()+"/"+anchor.layer.instanceId+"/"+repeat;
      const rng=deterministic(settings.seed,id);
      const sourceFrame=mapDepth(anchor,kind,settings.projection,settings.span,rank);
      const jitter=(.12+settings.randomness*.9)*(1.28-settings.coherence*.45);
      const azimuth=radians(sourceFrame.rotation[1]);
      const displacement=repeat*(.52+1.22*(1-g.density));
      const offset=(rng()-.5)*jitter;
      const shift=[offset+Math.sin(azimuth)*displacement,(rng()-.5)*jitter*.68,Math.cos(azimuth)*displacement+(rng()-.5)*jitter];
      const position=sourceFrame.centre.map((n,axis)=>n+g.offset[axis]+shift[axis]);
      const rotation=sourceFrame.rotation.map((n,axis)=>n+g.rotation[axis]+(rng()-.5)*jitter*13);
      const shapeScale=clamp(.63+Math.sqrt(anchor.w*anchor.d)*1.46,.64,1.44);
      const scale=g.dimensions.map((n,axis)=>n*shapeScale*(axis===0&&["Line","Curve","Plane","Surface"].includes(kind)
        ? .81+.26*sourceFrame.proportion:1));
      if(settings.opacityShapes) scale[1]*=.4+.6*anchor.opacity;
      if(kind==="Line"&&i%4===2) rotation[2]+=70;
      elements.push({id,kind,position,rotation,scale,curvature:g.curvature,frame:sourceFrame.frame,
        variant:kind==="Volume"?(repeat+anchor.index)%3:0,layerIndex:anchor.index,
        source:{...anchor.source,signals:anchor.signal},trace:[],locked:false});
    }
  }
  return elements;
}
