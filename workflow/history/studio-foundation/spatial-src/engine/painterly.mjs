export const colourModes=[["neutral","Neutral"],["collage","Original collage colours"],
  ["constructivist","Constructivist colour"],["hybrid","Hybrid colour"]];
export const surfaceModes=[["smooth","Smooth"],["original","Original collage texture"],
  ["source","Source-derived brushwork"],["procedural","Procedural brushwork"]];
export const environments=[["studio","Neutral Studio"],["painterly","Painterly Atmosphere"],["landscape","Abstract Painting Landscape"]];
export const presets={
  pure:{colour:"constructivist",surface:"smooth",environment:"studio",balance:.85,contrast:.60,saturation:.57,
    strength:.18,scale:.54,direction:"auto",impasto:.09,background:.15,particles:0,roughness:.78},
  hybrid:{colour:"hybrid",surface:"source",environment:"painterly",balance:.70,contrast:.60,saturation:.59,
    strength:.68,scale:.55,direction:"auto",impasto:.35,background:.40,particles:0,roughness:.82},
  impressionism:{colour:"hybrid",surface:"source",environment:"landscape",balance:.48,contrast:.62,saturation:.69,
    strength:.88,scale:.67,direction:"source",impasto:.65,background:.61,particles:.10,roughness:.89},
};
export const clamp=(n,min=0,max=1)=>Math.min(max,Math.max(min,n));
const grey=v=>.2126*v[0]+.7152*v[1]+.0722*v[2];
const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
export const blend=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
const neutral=[219,215,203];
const byte=v=>clamp(Math.round(v),0,255);
const rgb=values=>"rgb("+values.map(byte).join(",")+")";
const canvas=(w,h)=>Object.assign(document.createElement("canvas"),{width:w,height:h});
const chroma=p=>Math.max(...p)-Math.min(...p);

export function readTreatment(saved,legacy){
  const value={...presets.hybrid};
  for(const key of Object.keys(value))if(typeof value[key]==="number"&&Number.isFinite(saved?.[key]))value[key]=clamp(saved[key]);
  for(const [key,options] of [["colour",colourModes],["surface",surfaceModes],["environment",environments]])
    if(options.some(([id])=>id===saved?.[key]))value[key]=saved[key];
  if(["auto","source","longitudinal","crosswise"].includes(saved?.direction))value.direction=saved.direction;
  if(!saved&&legacy?.finish){
    value.colour=legacy.finish==="neutral"?"neutral":"collage";
    value.surface=legacy.finish==="brushwork"?"source":"smooth";
    if(Number.isFinite(legacy.brushStrength))value.strength=clamp(legacy.brushStrength);
  }
  return value;
}

export function referencePalette(image){
  const c=canvas(64,64),ctx=c.getContext("2d",{willReadFrequently:true});
  ctx.drawImage(image,0,0,64,64);
  const pixels=ctx.getImageData(3,3,58,58).data,bins=new Map();
  for(let i=0;i<pixels.length;i+=4){
    if(pixels[i+3]<210)continue;
    const colour=[pixels[i],pixels[i+1],pixels[i+2]],key=colour.map(n=>n>>5).join("/");
    const bin=bins.get(key)??{count:0,total:[0,0,0]};
    bin.count++;colour.forEach((v,j)=>{bin.total[j]+=v;});bins.set(key,bin);
  }
  const ranked=[...bins.values()].map(({count,total})=>({count,colour:total.map(n=>n/count)}))
    .sort((a,b)=>b.count-a.count);
  const results=[];
  for(const bin of ranked){
    if(bin.count<12||results.some(tone=>distance(tone,bin.colour)<38))continue;
    results.push(bin.colour);
    if(results.length===6)break;
  }
  for(const bin of [...ranked].sort((a,b)=>chroma(b.colour)-chroma(a.colour))){
    if(bin.count<7||chroma(bin.colour)<48||results.some(tone=>distance(tone,bin.colour)<45))continue;
    results.push(bin.colour);
    if(results.length>=8)break;
  }
  return results;
}

export function surfaceEvidence(sample){
  if(!sample?.paint)return null;
  const side=Math.round(Math.sqrt(sample.paint.length/4));
  const pixel=(x,y)=>grey(sample.paint.subarray((y*side+x)*4,(y*side+x)*4+3));
  let xx=0,yy=0,xy=0,count=0,strong=0;
  for(let y=3;y<side-3;y+=2)for(let x=3;x<side-3;x+=2){
    const dx=pixel(x+1,y)-pixel(x-1,y),dy=pixel(x,y+1)-pixel(x,y-1);
    xx+=dx*dx;yy+=dy*dy;xy+=dx*dy;count++;
    if(Math.hypot(dx,dy)>12)strong++;
  }
  const energy=Math.sqrt((xx+yy)/count);
  const direction=Math.atan2(2*xy,xx-yy)/2+Math.PI/2;
  const coherence=Math.hypot(xx-yy,2*xy)/Math.max(1,xx+yy);
  return {direction,coherence,density:strong/count,energy,scale:clamp(1-strong/count,.25,.85),
    reliable:energy>=3.4&&strong/count>.025};
}

export function resolvePaint(element,treatment,override,sources,references){
  const local=sources.get(element.source.layerId);
  const palette=references.get(element.source.referenceId)??[];
  const ranked=[...palette].sort((a,b)=>(1.35*chroma(b)+Math.abs(grey(b)-170)*.25)-(1.35*chroma(a)+Math.abs(grey(a)-170)*.25));
  const dominant=ranked[0]??local?.palette??neutral;
  const light=[...palette].sort((a,b)=>grey(b)-grey(a))[0]??blend(dominant,neutral,.60);
  const tier=element.composition?.tier??"secondary";
  const related=(element.source.referenceIds??[]).flatMap(id=>references.get(id)??[]);
  const candidates=related.length>palette.length?related:[...palette,...[...references.values()].flat()];
  const accent=[...candidates].sort((a,b)=>(chroma(b)*1.04+distance(b,dominant)*.29)-
    (chroma(a)*1.04+distance(a,dominant)*.29))[0]??blend(dominant,light,.3);
  const mass=element.scale[0]*element.scale[2];
  const foundation=chroma(dominant)<34?blend(dominant,accent,.22):dominant;
  let base=tier==="primary"?blend(foundation,light,.16):tier==="accent"?accent:
    blend(light,dominant,chroma(dominant)>45?.67:mass>3?.45:.26);
  if(treatment.colour==="neutral")base=neutral;
  if(treatment.colour==="collage")base=local?.palette??neutral;
  if(treatment.colour==="hybrid")base=blend(base,local?.palette??base,(1-treatment.balance)*.24);
  const mid=grey(base);
  base=base.map(v=>byte(127+(mid-127)*(.66+.66*treatment.contrast)+(v-mid)*(.38+1.21*treatment.saturation)));
  if(override?.base&&/^#[0-9a-f]{6}$/i.test(override.base)){
    base=[1,3,5].map(i=>parseInt(override.base.slice(i,i+2),16));
  }
  const brush=local?.evidence;
  let surface=treatment.surface,fallback=false;
  if((surface==="source"&&!brush?.reliable)||(surface==="original"&&!local)){
    surface="procedural";fallback=true;
  }
  const along=element.kind==="Line"||element.kind==="Curve"||element.composition?.primitive==="support";
  let angle=along?0:brush?.direction??.24;
  if(treatment.direction==="source")angle=brush?.direction??angle;
  if(treatment.direction==="longitudinal")angle=0;
  if(treatment.direction==="crosswise")angle=Math.PI/2;
  return {base,local,brush,surface,fallback,tier,along,angle,
    intensity:(override?.strength??treatment.strength)*(tier==="primary"?1:tier==="accent"?.53:.73),
    scale:override?.scale??treatment.scale,impasto:override?.impasto??treatment.impasto,
    roughness:override?.roughness??treatment.roughness,
    pigment:local?.palette??dominant,variation:treatment.colour==="hybrid"?1-treatment.balance:treatment.colour==="neutral"?.10:.65,
  };
}

function generator(key){
  let state=2166136261;
  for(const ch of key)state=Math.imul(state^ch.charCodeAt(0),16777619);
  return ()=>{state=(Math.imul(state,1664525)+1013904223)|0;return (state>>>0)/4294967296;};
}

function proceduralTile(style,key,size){
  const c=canvas(size,size),ctx=c.getContext("2d"),random=generator(key);
  ctx.fillStyle="rgb(128,128,128)";ctx.fillRect(0,0,size,size);
  const length=(.6+style.scale*1.36)*(style.along?1.34:1);
  const count=Math.round(340-length*72);
  for(let i=0;i<count;i++){
    const x=random()*size,y=random()*size,l=(5+random()*20)*length,w=1.3+random()*4.9;
    const angle=style.angle+(random()-.5)*(style.along?.56:1.36),value=128+(random()-.5)*91;
    ctx.save();ctx.translate(x,y);ctx.rotate(angle);
    ctx.fillStyle=rgb([value,value+(random()-.5)*21,value+(random()-.5)*24]);ctx.globalAlpha=.4+random()*.45;
    ctx.beginPath();ctx.ellipse(0,0,l,w,0,0,Math.PI*2);ctx.fill();ctx.restore();
  }
  return ctx.getImageData(0,0,size,size).data;
}

export function makePaintMaps(style,key){
  if(style.surface==="smooth"||style.intensity<.002)return null;
  const size=128,albedo=canvas(size,size),height=canvas(size,size);
  const a=albedo.getContext("2d"),h=height.getContext("2d");
  const image=a.createImageData(size,size),relief=h.createImageData(size,size);
  const procedural=style.surface==="procedural"?proceduralTile(style,key,size):null;
  const sample=style.local,sourceSide=sample?Math.round(Math.sqrt(sample.paint.length/4)):0;
  const rotation=(style.brush?.direction??0)-style.angle;
  const s=Math.sin(rotation),c=Math.cos(rotation);
  const wrap=v=>{const p=((v%2)+2)%2;return p>1?2-p:p;};
  const rate=style.surface==="original"?1:.65+1.25*(1-style.scale)+.30*(style.brush?.scale??.5);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const i=(y*size+x)*4,u=x/(size-1)-.5,v=y/(size-1)-.5;
    let residual,raw;
    if(procedural){
      residual=[0,1,2].map(j=>procedural[i+j]-128);
      raw=residual;
    }else{
      const ax=style.surface==="original"?u:(u*c-v*s)*(style.along?.75:1)*rate;
      const ay=style.surface==="original"?v:(u*s+v*c)*rate;
      const index=(Math.round(wrap(ay+.5)*(sourceSide-1))*sourceSide+Math.round(wrap(ax+.5)*(sourceSide-1)))*4;
      residual=[0,1,2].map(j=>sample.detail[index+j]*sample.gain);
      raw=[0,1,2].map(j=>sample.paint[index+j]-sample.palette[j]);
    }
    const tone=grey(residual),pigmentGrey=grey(style.pigment);
    const edge=Math.min(1,.50+Math.min(x,y,size-x-1,size-y-1)/8);
    const intensity=style.intensity*edge;
    for(let j=0;j<3;j++){
      const broken=style.surface==="original"?raw[j]*.82+residual[j]*.20:raw[j]*.19+residual[j]*.63;
      const pigment=(residual[j]-tone)*.61+(style.pigment[j]-pigmentGrey)*tone*.010;
      image.data[i+j]=byte(style.base[j]+intensity*(broken*.67+pigment*style.variation*1.29));
      relief.data[i+j]=byte(128+clamp(tone,-50,50)*2.1*edge);
    }
    image.data[i+3]=relief.data[i+3]=255;
  }
  a.putImageData(image,0,0);h.putImageData(relief,0,0);
  return {albedo,height};
}

export function environmentColours(sources,intensity,mode){
  const tones=[...sources.values()].map(source=>source.palette);
  const pigment=tones.length?[0,1,2].map(i=>tones.reduce((sum,p)=>sum+p[i],0)/tones.length):[154,171,165];
  const rich=mode==="landscape"?.61:.34;
  const amount=mode==="studio"?0:rich*intensity;
  const horizon=blend([230,227,214],pigment,amount);
  const top=blend([209,220,224],pigment,amount*.81);
  const floor=blend([220,219,207],pigment,amount*.48);
  const c=canvas(64,128),ctx=c.getContext("2d"),gradient=ctx.createLinearGradient(0,0,0,128);
  gradient.addColorStop(0,rgb(top));gradient.addColorStop(.68,rgb(horizon));gradient.addColorStop(1,rgb(floor));
  ctx.fillStyle=gradient;ctx.fillRect(0,0,64,128);
  return {canvas:c,horizon,top,floor};
}
