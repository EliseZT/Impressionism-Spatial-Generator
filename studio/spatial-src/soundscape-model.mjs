export const defaultMix={master:.72,global:.48,regional:.62,local:.82};

const priorities={Surface:0,Plane:1,Volume:2,Curve:3,Line:4,Point:5};
const distance=(a,b)=>Math.hypot(...a.map((value,i)=>value-b[i]));
const meanPosition=items=>items[0].position.map((_,i)=>items.reduce((sum,item)=>sum+item.position[i],0)/items.length);

function recording(entry){
  if(!entry?.asset?.startsWith("media/listening/"))return null;
  return {id:entry.id,title:entry.title,category:entry.category,asset:"/"+entry.asset,
    author:entry.author,license:entry.license,source:entry.source,licenseUrl:entry.license_url,origin:"Screened archive preview"};
}

export function sourceCatalog(rows){
  return new Map(rows.filter(row=>row.status==="active").map(recording).filter(Boolean).map(row=>[row.id,row]));
}

export function soundscape(collage,model,catalog,span){
  const locals=[];
  for(const layer of collage.layers){
    const items=model.elements.filter(ele=>ele.source.layerId===layer.instanceId&&!ele.bridge);
    if(!items.length)continue;
    const object=items.sort((a,b)=>priorities[a.kind]-priorities[b.kind]||a.id.localeCompare(b.id))[0];
    const match=layer.audioRecommendation, base=catalog.get(match?.id);
    const matchedClip=base&&new RegExp("^/media/segments/"+base.id+"_clip_[0-9]+\\.ogg$").test(match.clip);
    const screenedRecording=base&&match.clip===base.asset;
    const sound=(matchedClip||screenedRecording)?{...base,asset:match.clip,
      origin:match.method==="screened category fallback"?"Screened category suggestion":"Collage recommendation",
      score:match.cosine,sourceStartSeconds:match.sourceStartSeconds,sourceStopSeconds:match.sourceStopSeconds}:null;
    locals.push({id:"local/"+layer.instanceId,kind:"local",label:layer.fragmentId,elementId:object.id,
      layerId:layer.instanceId,position:[...object.position],radius:Math.max(6,Math.min(13,span*.56)),defaultSound:sound});
  }
  const ordered=[...locals].sort((a,b)=>a.position[0]-b.position[0]);
  const split=Math.ceil(ordered.length/2);
  const groups=ordered.length>1?[ordered.slice(0,split),ordered.slice(split)]:ordered.length?[ordered]:[];
  const archive=[...catalog.values()];
  const ambient=catalog.get("nature_112")??archive.find(item=>item.category==="wind")??archive[0]??null;
  const used=new Set([ambient?.id,...locals.map(local=>local.defaultSound?.id)]);
  const regions=groups.map((group,i)=>{
    const categories=group.map(local=>local.defaultSound?.category).filter(Boolean);
    const ranked=[...new Set(categories)].sort((a,b)=>categories.filter(x=>x===b).length-categories.filter(x=>x===a).length);
    const bed=ranked.map(key=>archive.find(item=>item.category===key&&!used.has(item.id))).find(Boolean)
      ??archive.find(item=>["wetland","stream","vegetation","wind"].includes(item.category)&&!used.has(item.id))
      ??group.find(item=>item.defaultSound)?.defaultSound??null;
    used.add(bed?.id);
    const [x,,z]=meanPosition(group);
    const name=groups.length===1?"Central zone":i===0?"West zone":"East zone";
    return {id:"region/"+i,kind:"regional",label:name,position:[x,1.64,z],radius:span*.78,
      layerIds:group.map(local=>local.layerId),defaultSound:bed};
  });
  return [{id:"global",kind:"global",label:"Whole scene",position:null,radius:null,defaultSound:ambient},...regions,...locals];
}

export function selectedSound(emitter,overrides,catalog){
  const value=overrides.get(emitter.id);
  if(value==="mute")return null;
  return value?catalog.get(value)??null:emitter.defaultSound;
}

const clamp=(n,min=0,max=1)=>Math.min(max,Math.max(min,n));
const smooth=(a,b,value)=>{
  const t=clamp((value-a)/(b-a));
  return t*t*(3-2*t);
};

export function attenuation(emitter,listener){
  if(emitter.kind==="global")return {distance:null,gain:1};
  const metres=emitter.kind==="regional"
    ?Math.hypot(listener[0]-emitter.position[0],listener[2]-emitter.position[2])
    :distance(listener,emitter.position);
  if(emitter.kind==="regional")return {distance:metres,gain:1-smooth(emitter.radius*.22,emitter.radius,metres)};
  const inverse=1/(1+(Math.max(0,metres-1.25)/2.75)**2);
  return {distance:metres,gain:inverse*(1-smooth(emitter.radius*.65,emitter.radius,metres))};
}
