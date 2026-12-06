export const finishes=[
  ["neutral","Neutral"],
  ["palette","Collage colours"],
  ["brushwork","Collage colours + brushwork"],
];
export const defaultFinish={finish:"brushwork",brushStrength:.8};
const tileSize=96;
const luma=(r,g,b)=>.2126*r+.7152*g+.0722*b;
const byte=value=>Math.max(0,Math.min(255,Math.round(value)));

function canvas(width,height){
  return Object.assign(document.createElement("canvas"),{width,height});
}

function opaquePatch(pixels,width,height){
  const stride=width+1, coverage=new Float32Array(stride*(height+1));
  for(let y=0;y<height;y++){
    let sum=0;
    for(let x=0;x<width;x++){
      sum+=pixels[(y*width+x)*4+3]>=227 ? 1 : 0;
      coverage[(y+1)*stride+x+1]=coverage[y*stride+x+1]+sum;
    }
  }
  let best;
  for(const fraction of [.68,.52,.36,.22]){
    const w=Math.max(2,Math.round(width*fraction)),h=Math.max(2,Math.round(height*fraction));
    for(let j=0;j<=6;j++)for(let i=0;i<=6;i++){
      const x=Math.round(i*(width-w)/6),y=Math.round(j*(height-h)/6);
      const amount=coverage[(y+h)*stride+x+w]-coverage[y*stride+x+w]
        -coverage[(y+h)*stride+x]+coverage[y*stride+x];
      const opaque=amount/(w*h);
      const score=opaque+.14*fraction-.04*Math.hypot(i-3,j-3)/4.25;
      if(!best||score>best.score) best={x,y,w,h,score,opaque};
    }
  }
  return best;
}

export function samplePaint(image,layer){
  const {crop,sourceDimensions}=layer;
  const sx=image.naturalWidth/sourceDimensions.width,sy=image.naturalHeight/sourceDimensions.height;
  const w=Math.max(2,Math.round(crop.width*sx)),h=Math.max(2,Math.round(crop.height*sy));
  const source=canvas(w,h),ctx=source.getContext("2d",{willReadFrequently:true});
  ctx.drawImage(image,crop.x*sx,crop.y*sy,crop.width*sx,crop.height*sy,0,0,w,h);
  const pixels=ctx.getImageData(0,0,w,h).data;
  const channels=[0,0,0];
  let weight=0;
  for(let i=0;i<pixels.length;i+=4){
    const alpha=pixels[i+3]/255;
    for(let c=0;c<3;c++) channels[c]+=pixels[i+c]*alpha;
    weight+=alpha;
  }
  if(weight<1) return null;
  const palette=channels.map(sum=>byte(sum/weight));
  const patch=opaquePatch(pixels,w,h),sample=canvas(tileSize,tileSize);
  const tile=sample.getContext("2d",{willReadFrequently:true});
  tile.fillStyle="rgb("+palette.join(",")+")";
  tile.fillRect(0,0,tileSize,tileSize);
  tile.drawImage(source,patch.x,patch.y,patch.w,patch.h,0,0,tileSize,tileSize);
  const paint=tile.getImageData(0,0,tileSize,tileSize).data;
  tile.filter="blur(4px)";
  tile.drawImage(canvasWithPixels(paint),0,0);
  const smooth=tile.getImageData(0,0,tileSize,tileSize).data;
  const detail=new Float32Array(paint.length),magnitudes=[];
  for(let i=0;i<paint.length;i+=4){
    for(let c=0;c<3;c++) detail[i+c]=paint[i+c]-smooth[i+c];
    magnitudes.push(Math.abs(luma(detail[i],detail[i+1],detail[i+2])));
  }
  magnitudes.sort((a,b)=>a-b);
  const gain=Math.min(3.8,24/Math.max(6,magnitudes[Math.floor(magnitudes.length*.95)]));
  return {
    fragmentId:layer.fragmentId,palette,paint,detail,gain,
    patchNormalized:[(crop.x+patch.x/w*crop.width)/sourceDimensions.width,
      (crop.y+patch.y/h*crop.height)/sourceDimensions.height,
      patch.w/w*crop.width/sourceDimensions.width,patch.h/h*crop.height/sourceDimensions.height],
  };
}

function canvasWithPixels(pixels){
  const output=canvas(tileSize,tileSize);
  output.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(pixels),tileSize,tileSize),0,0);
  return output;
}

export function paintTiles(sample,strength){
  const {palette,paint,detail,gain}=sample;
  const albedo=new Uint8ClampedArray(paint.length),height=new Uint8ClampedArray(paint.length);
  for(let y=0;y<tileSize;y++)for(let x=0;x<tileSize;x++){
    const i=(y*tileSize+x)*4;
    const taper=Math.min(1,Math.min(x,y,tileSize-1-x,tileSize-1-y)/9);
    const grain=luma(detail[i],detail[i+1],detail[i+2]);
    const rise=byte(128+grain*gain*taper*2);
    for(let c=0;c<3;c++){
      const colour=paint[i+c]-palette[c];
      const chroma=detail[i+c]-grain;
      albedo[i+c]=byte(palette[c]+strength*taper*(.84*colour+gain*(.62*grain+.90*chroma)));
      height[i+c]=rise;
    }
    albedo[i+3]=height[i+3]=255;
  }
  return {albedo:canvasWithPixels(albedo),height:canvasWithPixels(height)};
}
