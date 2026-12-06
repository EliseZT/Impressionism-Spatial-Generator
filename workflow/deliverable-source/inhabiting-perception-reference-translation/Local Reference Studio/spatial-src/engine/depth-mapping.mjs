import {clamp,radians} from "./composition-analysis.mjs";

export const projections=["Plan","Section","Elevation","Spatial Projection","Hybrid Projection"];
export function mapDepth(anchor,kind,projection,span,rank) {
  const {u,v,w,d,angle,signal}=anchor;
  const x=u*span,z=v*span*.76;
  const azimuth=-signal.axis;
  const incline=clamp(signal.diagonal*38,0,38);
  const y=Math.max(.42,.72+rank*1.75);
  const centre=[x,y,z];
  const rotation=[0,azimuth,0];
  let frame=projection;
  if(projection==="Hybrid Projection") {
    frame=({Point:"Section",Line:"Plan",Curve:"Spatial Projection",Plane:"Elevation",Surface:"Spatial Projection",Volume:"Plan"})[kind];
    if(kind==="Plane"&&anchor.index%2===0) frame="Plan";
  }
  if(frame==="Section") {
    centre[0]=x*.36+rank*2.6-1.1;
    centre[1]=Math.max(.45,y-v*span*.4);
    centre[2]=u*span*.7+z*.42;
    rotation[2]=kind==="Point"?0:55;
  }
  if(frame==="Elevation") {
    centre[1]=Math.max(.45,y-v*span*.45);
    centre[2]=z*.48+(rank-.5)*2.8;
    rotation[0]=kind==="Plane"?90:14;
    rotation[1]=azimuth*.48;
  }
  if(frame==="Spatial Projection") {
    centre[1]=Math.max(.45,y-v*span*.24+1.13);
    centre[2]=z*.83+x*.24;
    rotation[0]=12+incline;
    rotation[2]=clamp(angle*.32,-20,20);
  }
  if(frame==="Plan"&&kind==="Line"&&anchor.index%3===1) rotation[2]=12;
  return {centre,rotation,frame,proportion:clamp(w/Math.max(.035,d),.45,3.05)};
}

export function compositionDepth(node,kind,projection,span,rank,verticalInfluence){
  const [x,z]=node.center.map(value=>value*span);
  const roleHeight=node.role==="dominant"?1.04:node.role==="counterweight"?.72:.40;
  const y=.46+roleHeight+rank*(.38+verticalInfluence*2.06);
  let frame=projection;
  if(projection==="Hybrid Projection"){
    frame=node.role==="dominant"?"Plan":node.role==="counterweight"?"Elevation":"Spatial Projection";
  }
  const direction=Math.sign(Math.sin(radians(node.angle)))||1;
  const pitch=frame==="Elevation"?(kind==="Plane"?82:16):frame==="Section"?48:frame==="Spatial Projection"?24:0;
  return {centre:[x,y+(frame==="Spatial Projection"?.52:0),z],
    rotation:[pitch*verticalInfluence,-node.angle,direction*(frame==="Section"?16:frame==="Spatial Projection"?9:0)*verticalInfluence],
    frame};
}

export function sizeBounds(element) {
  const [x,y,z]=element.rotation.map(radians);
  const a=Math.cos(x),b=Math.sin(x),c=Math.cos(y),d=Math.sin(y),e=Math.cos(z),f=Math.sin(z);
  const [u,v,w]=element.scale.map(n=>n/2);
  return [
    Math.abs(c*e)*u+Math.abs(c*f)*v+Math.abs(d)*w,
    Math.abs(a*f+b*e*d)*u+Math.abs(a*e-b*f*d)*v+Math.abs(b*c)*w,
    Math.abs(b*f-a*e*d)*u+Math.abs(b*e+a*f*d)*v+Math.abs(a*c)*w,
  ];
}
