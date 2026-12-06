export const defaults = {
  siteWidth:18, planSpacing:.65, levelSpacing:1.75, thickness:.26,
  assignment:"order", supports:true, transitions:true, projections:true, overrides:{},
};

export const colours = ["#496251","#426e76","#547c66","#767653","#6d617b","#576f8a","#7a6561"];
const radians = degrees => degrees*Math.PI/180;
const clamp = (number,low,high) => Math.min(high,Math.max(low,number));
const cross = (a,b,c) => (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);

export function validateCollage(value) {
  if(value?.schema!=="inhabiting-perception.collage/v1") throw new Error("Choose a Collage Studio JSON export.");
  const width=value.canvas?.width,height=value.canvas?.height;
  if(![width,height].every(n=>Number.isFinite(n)&&n>0&&n<=20000)) throw new Error("Invalid canvas dimensions.");
  if(!Array.isArray(value.layers)||value.layers.length===0||value.layers.length>32) {
    throw new Error("Import a collage containing between 1 and 32 layers.");
  }
  const layers=value.layers.map((row,index)=>{
    const {centerX,centerY,angleDegrees,scaleX,scaleY,opacity}=row.transform??{};
    const {width:w,height:h,x,y}=row.crop??{};
    const sourceWidth=row.sourceDimensions?.width,sourceHeight=row.sourceDimensions?.height;
    if(![centerX,centerY,angleDegrees,scaleX,scaleY,opacity,w,h,x,y,sourceWidth,sourceHeight,row.zIndex].every(Number.isFinite)
      || w<=0||h<=0||scaleX<=0||scaleY<=0||x<0||y<0||x+w>sourceWidth||y+h>sourceHeight
      || Math.abs(centerX)>width*4||Math.abs(centerY)>height*4||w*scaleX>width*4||h*scaleY>height*4) {
      throw new Error("Layer "+(index+1)+" contains invalid crop or transform values.");
    }
    return {
      instanceId:String(row.instanceId??"").slice(0,100),
      fragmentId:String(row.fragmentId??"").slice(0,100),
      category:String(row.category??"").slice(0,100),
      crop:{x,y,width:w,height:h},
      sourceDimensions:{width:sourceWidth,height:sourceHeight},
      transform:{centerX,centerY,angleDegrees,scaleX,scaleY,opacity:clamp(opacity,0,1)},zIndex:row.zIndex,
      compositionReferenceId:typeof row.compositionReference?.id==="string"?row.compositionReference.id.slice(0,100):null,
      audioRecommendationId:typeof row.audioRecommendation?.id==="string"?row.audioRecommendation.id.slice(0,100):null,
    };
  }).sort((a,b)=>a.zIndex-b.zIndex);
  if(new Set(layers.map(row=>row.instanceId)).size!==layers.length||layers.some(row=>!row.instanceId)) {
    throw new Error("Each layer needs a unique instance ID.");
  }
  return {canvas:{width,height},layers};
}

export function polygon(deck) {
  const c=Math.cos(deck.angle),s=Math.sin(deck.angle);
  return [[-1,-1],[1,-1],[1,1],[-1,1]].map(([signX,signZ])=>{
    const u=signX*deck.width/2,v=signZ*deck.depth/2;
    return [deck.x+c*u-s*v,deck.z+s*u+c*v];
  });
}

function overlap(a,b) {
  let points=polygon(a);
  const boundary=polygon(b);
  for(let i=0;i<4;i++) {
    const start=boundary[i],end=boundary[(i+1)%4];
    const next=[];
    for(let j=0;j<points.length;j++) {
      const p=points[j],q=points[(j+1)%points.length];
      const cp=cross(start,end,p),cq=cross(start,end,q);
      if(cp>=0) next.push(p);
      if((cp>=0)!==(cq>=0)) {
        const t=cp/(cp-cq);
        next.push([p[0]+(q[0]-p[0])*t,p[1]+(q[1]-p[1])*t]);
      }
    }
    points=next;
  }
  return Math.abs(points.reduce((sum,p,i)=>{const q=points[(i+1)%points.length];return sum+p[0]*q[1]-p[1]*q[0];},0))/2;
}

function edgeDistance(deck,ux,uz) {
  const c=Math.cos(deck.angle),s=Math.sin(deck.angle);
  const x=Math.abs(c*ux+s*uz),z=Math.abs(-s*ux+c*uz);
  return Math.min(deck.width/2/Math.max(x,1e-8),deck.depth/2/Math.max(z,1e-8));
}

function landingClearance(deck,point,ux,uz) {
  const c=Math.cos(deck.angle),s=Math.sin(deck.angle);
  const dx=point[0]-deck.x,dz=point[1]-deck.z;
  // Include the half-width of the flight where its top meets the deck.
  return Math.abs(c*dx+s*dz)+Math.abs(-c*uz+s*ux)*.38<=deck.width/2+.04 &&
    Math.abs(-s*dx+c*dz)+Math.abs(s*uz+c*ux)*.38<=deck.depth/2+.04;
}

export function translate(collage,settings) {
  const scale=settings.siteWidth/collage.canvas.width;
  const siteDepth=collage.canvas.height*scale;
  const t=settings.thickness;
  const pitch=Math.max(settings.levelSpacing,t+.12);
  const decks=collage.layers.map((layer,index)=>{
    const p=layer.transform;
    const normalizedY=clamp(p.centerY/collage.canvas.height,0,1);
    const level=(Object.hasOwn(settings.overrides,layer.instanceId)?settings.overrides[layer.instanceId]:undefined) ??
      (settings.assignment==="depth"?Math.round((1-normalizedY)*3)
        :Math.min(6,Math.round(index*Math.min(1,6/Math.max(1,collage.layers.length-1)))));
    return {
      id:layer.instanceId,fragmentId:layer.fragmentId,category:layer.category,order:index,
      colour:colours[index%colours.length],opacity:p.opacity,
      x:(p.centerX-collage.canvas.width/2)*scale*settings.planSpacing,
      z:(p.centerY-collage.canvas.height/2)*scale*settings.planSpacing,
      width:Math.max(.08,layer.crop.width*p.scaleX*scale),depth:Math.max(.08,layer.crop.height*p.scaleY*scale),
      angle:radians(p.angleDegrees%360),level,top:t+level*pitch,bottom:level*pitch,
      crop:layer.crop,
    };
  });
  const stacks=[];
  for(let i=0;i<decks.length;i++) for(let j=i+1;j<decks.length;j++) {
    const a=decks[i],b=decks[j];
    const area=overlap(a,b);
    if(area<.025) continue;
    const [lower,upper]=a.top<=b.top?[a,b]:[b,a];
    stacks.push({lower:lower.id,upper:upper.id,area,
      clearGap:upper.bottom-lower.top,relationship:upper.level===lower.level?"same-level overlap":"vertical overlap"});
  }
  const stairs=[];
  const tiers=[...new Set(decks.map(deck=>deck.level))].sort((a,b)=>a-b);
  if(settings.transitions) for(let i=1;i<tiers.length;i++) {
    const candidates=[];
    for(const low of decks.filter(deck=>deck.level===tiers[i-1])) {
      for(const high of decks.filter(deck=>deck.level===tiers[i])) {
        const dx=high.x-low.x,dz=high.z-low.z;
        const distance=Math.hypot(dx,dz);
        if(distance<.001) continue;
        const ux=dx/distance,uz=dz/distance;
        const edgeA=edgeDistance(low,ux,uz),edgeB=edgeDistance(high,ux,uz);
        if(distance<=edgeA+edgeB+.12) continue;
        const endA=Math.max(0,edgeA-.42),endB=Math.max(0,edgeB-.42);
        const from=[low.x+ux*endA,low.top,low.z+uz*endA];
        const to=[high.x-ux*endB,high.top,high.z-uz*endB];
        const run=distance-endA-endB,rise=high.top-low.top;
        const steps=Math.ceil(rise/.23);
        if(run/steps<.18 || !landingClearance(low,[from[0],from[2]],ux,uz)
          || !landingClearance(high,[to[0],to[2]],ux,uz)) continue;
        candidates.push({fromId:low.id,toId:high.id,from,to,run,rise,steps,width:.76,angle:Math.atan2(uz,ux)});
      }
    }
    candidates.sort((a,b)=>a.run-b.run);
    if(candidates[0]) stairs.push(candidates[0]);
  }
  const supports=[];
  if(settings.supports) for(const deck of decks.filter(item=>item.bottom>.1)) {
    const c=Math.cos(deck.angle),s=Math.sin(deck.angle);
    const narrowAlongX=deck.width<deck.depth;
    for(const side of [-1,1]) {
      const u=narrowAlongX?0:side*deck.width*.31;
      const v=narrowAlongX?side*deck.depth*.31:0;
      supports.push({deckId:deck.id,x:deck.x+c*u-s*v,z:deck.z+s*u+c*v,height:deck.bottom});
    }
  }
  return {siteWidth:settings.siteWidth,siteDepth,levelSpacing:pitch,decks,stacks,stairs,supports};
}
