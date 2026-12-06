const $=id=>document.getElementById(id);
export const clamp=(value,low,high)=>Math.min(high,Math.max(low,value));

export function createCropEditor(onApply) {
  const dialog=$("crop-dialog"), stage=$("crop-stage"), source=$("crop-image"), box=$("crop-box");
  const fields=["x","y","w","h"].map(key=>$("crop-"+key));
  let object, dimensions, rect, pointer;

  function draw() {
    const {w,h}=dimensions;
    const style=box.style;
    [style.left,style.top,style.width,style.height]=[rect.x/w,rect.y/h,rect.w/w,rect.h/h].map(value=>value*100+"%");
    for(const [i,value] of [rect.x,rect.y,rect.w,rect.h].entries()) fields[i].value=value;
  }

  function bounded(input) {
    const x=clamp(Math.round(input.x),0,dimensions.w-1);
    const y=clamp(Math.round(input.y),0,dimensions.h-1);
    return {x,y,w:clamp(Math.round(input.w),1,dimensions.w-x),h:clamp(Math.round(input.h),1,dimensions.h-y)};
  }

  for(const [i,key] of ["x","y","w","h"].entries()) fields[i].addEventListener("change",()=>{
    const value=fields[i].valueAsNumber;
    rect=bounded({...rect,[key]:Number.isFinite(value)?value:rect[key]});
    draw();
  });
  $("reset-crop").addEventListener("click",()=>{
    rect={x:0,y:0,...dimensions};
    draw();
  });
  $("cancel-crop").addEventListener("click",()=>dialog.close());
  $("apply-crop").addEventListener("click",()=>{
    // Read all fields so keyboard and pointer changes share the same bounds.
    const current={...rect};
    for(const [i,key] of ["x","y","w","h"].entries()){
      if(Number.isFinite(fields[i].valueAsNumber)) current[key]=fields[i].valueAsNumber;
    }
    onApply(object,bounded(current));
    dialog.close();
  });
  box.addEventListener("pointerdown",event=>{
    if(event.button!==0) return;
    event.preventDefault();
    pointer={id:event.pointerId,handle:event.target.dataset.handle??"move",rect:{...rect},x:event.clientX,y:event.clientY};
    box.setPointerCapture(event.pointerId);
  });
  box.addEventListener("pointermove",event=>{
    if(!pointer || pointer.id!==event.pointerId) return;
    const bounds=stage.getBoundingClientRect();
    const dx=Math.round((event.clientX-pointer.x)*dimensions.w/bounds.width);
    const dy=Math.round((event.clientY-pointer.y)*dimensions.h/bounds.height);
    const {x,y,w,h}=pointer.rect;
    const handle=pointer.handle;
    if(handle==="move") rect={
      x:clamp(x+dx,0,dimensions.w-w),y:clamp(y+dy,0,dimensions.h-h),w,h,
    };
    else {
      const left=handle.includes("w")?clamp(x+dx,0,x+w-1):x;
      const top=handle.includes("n")?clamp(y+dy,0,y+h-1):y;
      const right=handle.includes("e")?clamp(x+w+dx,x+1,dimensions.w):x+w;
      const bottom=handle.includes("s")?clamp(y+h+dy,y+1,dimensions.h):y+h;
      rect={x:left,y:top,w:right-left,h:bottom-top};
    }
    draw();
  });
  for(const event of ["pointerup","pointercancel","lostpointercapture"]) box.addEventListener(event,()=>{pointer=undefined;});
  return {
    open(target,asset,original){
      object=target;
      dimensions=original;
      rect=bounded({x:object.cropX,y:object.cropY,w:object.width,h:object.height});
      source.src="/"+asset;
      source.style.aspectRatio=original.w+" / "+original.h;
      stage.style.width="min(100%, "+Math.min(670,390*original.w/original.h)+"px)";
      dialog.showModal();
      draw();
      fields[0].focus();
    },
  };
}
