import {clamp,radians} from "./composition-analysis.mjs";

export const hierarchyWeights={size:.25,visible:.20,layer:.15,saliency:.15,connectivity:.15,contrast:.10};
export const separation=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
export const axisDelta=(a,b)=>(((b-a+90)%180+180)%180)-90;
export const mixAxis=(a,b,weight)=>a+axisDelta(a,b)*weight;
export const pairKey=(a,b)=>JSON.stringify([a,b].sort());

export function makeCropMask(image,layer){
  const side=44,canvas=Object.assign(document.createElement("canvas"),{width:side,height:side});
  const ctx=canvas.getContext("2d",{willReadFrequently:true}),crop=layer.crop;
  const sx=image.naturalWidth/layer.sourceDimensions.width,sy=image.naturalHeight/layer.sourceDimensions.height;
  ctx.drawImage(image,crop.x*sx,crop.y*sy,crop.width*sx,crop.height*sy,0,0,side,side);
  const pixels=ctx.getImageData(0,0,side,side).data,alpha=new Uint8Array(side*side);
  for(let i=0;i<alpha.length;i++)alpha[i]=pixels[i*4+3];
  return {side,alpha};
}

function contrast(a,b){
  return a&&b?Math.hypot(...a.map((v,i)=>v-b[i]))/441.673:null;
}

export function collageGraph(analysis,features,palettes,masks,overlapInfluence){
  const width=88,height=62,aspect=features.canvas.aspect,n=features.elements.length,area=aspect/(width*height);
  const nodes=features.elements.map((node,i)=>{
    const mask=masks.get(node.id),source=analysis.anchors[i].fragment.features,theta=radians(node.rotation);
    const ratio=mask?mask.alpha.reduce((sum,x)=>sum+x,0)/(mask.alpha.length*255):1;
    return {...node,mask,cos:Math.cos(theta),sin:Math.sin(theta),originalArea:node.size[0]*node.size[1]*ratio,
      alphaBasis:mask?"sampled crop mask":"crop rectangle estimate",paletteRGB:palettes.get(node.id)??null,
      saliency:Number.isFinite(source.lightness_contrast)?clamp(source.lightness_contrast*.72+node.confidence*.28):null,
      visibleArea:0,clippedArea:0,centroidSum:[0,0]};
  });
  const overlap=Array.from({length:n},()=>new Float32Array(n));
  const hits=new Float32Array(n);
  for(let j=0;j<height;j++)for(let i=0;i<width;i++){
    const x=(i+.5)/width-.5,z=((j+.5)/height-.5)*aspect;
    for(let k=0;k<n;k++){
      const node=nodes[k],dx=x-node.center[0],dz=z-node.center[1];
      const u=(dx*node.cos+dz*node.sin)/node.size[0]+.5,v=(-dx*node.sin+dz*node.cos)/node.size[1]+.5;
      let alpha=0;
      if(u>=0&&u<1&&v>=0&&v<1){
        const mask=node.mask;
        alpha=node.opacity*(mask?mask.alpha[Math.floor(v*mask.side)*mask.side+Math.floor(u*mask.side)]/255:1);
      }
      hits[k]=alpha;
    }
    let remaining=1;
    for(let k=n-1;k>=0;k--){
      const hit=hits[k];if(hit<.004)continue;
      const node=nodes[k],seen=hit*remaining;
      node.clippedArea+=hit;node.visibleArea+=seen;
      node.centroidSum[0]+=x*seen;node.centroidSum[1]+=z*seen;
      remaining*=1-hit;
      for(let l=k-1;l>=0;l--)if(hits[l]>.004)overlap[l][k]+=Math.min(hit,hits[l]);
    }
  }
  const edges=[];
  for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){
    const a=nodes[i],b=nodes[j],d=separation(a.center,b.center);
    const ratio=overlap[i][j]/Math.max(.001,Math.min(a.clippedArea,b.clippedArea));
    const sizeRatio=Math.min(a.originalArea,b.originalArea)/Math.max(.0001,a.originalArea,b.originalArea);
    const directions=1-Math.abs(axisDelta(a.orientation,b.orientation))/90;
    const near=clamp(1-d/.65);
    const type=ratio*overlapInfluence>.52&&sizeRatio<.68?"containment":ratio*overlapInfluence>.095?"overlap":
      d<.37?"adjacency":"separation";
    edges.push({id:pairKey(a.id,b.id),a:a.id,b:b.id,type,distance:d,overlap:ratio,relativeScale:sizeRatio,
      directionalSimilarity:directions,colourContrast:contrast(a.paletteRGB,b.paletteRGB),
      repetition:directions>.77&&sizeRatio>.54,front:b.id,back:a.id,strength:Math.max(near*.70,ratio*overlapInfluence)});
  }
  for(const edge of edges){
    if(edge.type!=="containment")continue;
    const a=nodes.find(node=>node.id===edge.a),b=nodes.find(node=>node.id===edge.b);
    edge.container=a.originalArea>b.originalArea?a.id:b.id;
  }
  const result=nodes.map((node,i)=>{
    const incident=edges.filter(edge=>edge.a===node.id||edge.b===node.id);
    const centre=node.visibleArea>0?node.centroidSum.map(v=>v/node.visibleArea):node.center;
    const frontal=.46*i/Math.max(n-1,1)+.54*clamp(node.visibleArea/Math.max(.001,node.clippedArea));
    const colour=incident.map(edge=>edge.colourContrast).filter(value=>value!=null);
    const {mask,cos,sin,centroidSum,...base}=node;
    return {...base,visibleCentroid:centre,visibleArea:node.visibleArea*area,clippedArea:node.clippedArea*area,
      layerProminence:frontal,connectivity:incident.length?incident.reduce((sum,e)=>sum+e.strength,0)/incident.length:0,
      colourContrast:colour.length?colour.reduce((sum,v)=>sum+v,0)/colour.length:null};
  });
  return {nodes:result,edges,sampling:{width,height,method:"front-to-back alpha compositing of cropped source previews"}};
}

export function rankHierarchy(graph,options){
  const nodes=graph.nodes.filter(n=>n.opacity>.02&&n.clippedArea>0),weights=options.weights??hierarchyWeights;
  const maxArea=Math.max(.000001,...nodes.map(n=>n.originalArea)),maxVisible=Math.max(.000001,...nodes.map(n=>n.visibleArea));
  const ranked=nodes.map(node=>{
    const measures={size:node.originalArea/maxArea,visible:node.visibleArea/maxVisible,layer:node.layerProminence,
      saliency:node.saliency,connectivity:node.connectivity,contrast:node.colourContrast};
    const available=Object.keys(hierarchyWeights).filter(key=>measures[key]!=null&&weights[key]>0);
    const denominator=available.reduce((sum,key)=>sum+weights[key],0);
    const dominance=denominator?available.reduce((sum,key)=>sum+measures[key]*weights[key],0)/denominator:measures.size;
    const manual=options.modules?.[node.id],importance=manual?.weight??1;
    return {...node,measures,importance,dominance:dominance*importance,roleLock:manual?.role??"auto",coreLocked:!!manual?.locked};
  }).sort((a,b)=>b.dominance-a.dominance||a.stacking-b.stacking);
  const lead=ranked.find(node=>node.id===options.dominant)??ranked.find(node=>node.roleLock==="dominant")??
    ranked.find(node=>node.roleLock==="auto")??ranked[0];
  const median=ranked[Math.floor(ranked.length/2)]?.dominance??0;
  return ranked.map((node,i)=>{
    const focal=node.saliency!=null&&node.saliency>=Math.max(...ranked.map(item=>item.saliency??0))&&node!==lead;
    const role=node===lead?"dominant":node.roleLock==="accent"||node.roleLock==="auto"&&i>=2&&
      node.dominance<median&&node.dominance<lead.dominance*.69?"accent":"supporting";
    return {...node,role,focal};
  });
}
