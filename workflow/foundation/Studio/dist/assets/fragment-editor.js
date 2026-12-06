export async function api(path,method="GET",body) {
  const response=await fetch("/api/"+path,{method,...(body===undefined?{}:{
    headers:{"Content-Type":"application/json"},body:JSON.stringify(body),
  })});
  if(!response.ok){
    const problem=await response.json().catch(()=>({}));
    throw new Error(problem.error??"The local Studio server is unavailable.");
  }
  return response.headers.get("Content-Type").startsWith("image/")?response.blob():response.json();
}

export function loadImage(url) {
  const image=new Image();image.src=url;
  return image.decode().then(()=>image);
}

export function makeButton(text,action) {
  const button=Object.assign(document.createElement("button"),{type:"button",textContent:text,className:"button outline"});
  button.onclick=action;
  return button;
}

export function createFragmentEditor({saved,report}) {
  const $=id=>document.getElementById("fragment-"+id);
  const dialog=$("editor"),view=$("work-image"),overlay=$("work-mask"),viewport=$("scroll");
  const preview=$("preview"),tool=$("tool"),context=$("context"),polygon=$("complete");
  const display=overlay.getContext("2d");
  const work=document.createElement("canvas"),output=work.getContext("2d",{willReadFrequently:true});
  let art,source,asset,recipe,revision=0,pending,undo=[],redo=[],stroke=null,vertices=[],pan;
  let sourceScale=1,zoom=1,timer;
  const note=text=>{$("status").textContent=text;};
  const mark=()=>{undo.push(structuredClone(recipe));redo.length=0;};
  const point=e=>{
    const rect=overlay.getBoundingClientRect();
    return [Math.min(art.dimensions[0]-1,Math.max(0,Math.round((e.clientX-rect.left)*art.dimensions[0]/rect.width))),
      Math.min(art.dimensions[1]-1,Math.max(0,Math.round((e.clientY-rect.top)*art.dimensions[1]/rect.height)))];
  };
  function syncSize() {
    const width=Math.round(view.width*zoom);
    $("surface").style.width=width+"px";
  }
  function drawWorking() {
    display.clearRect(0,0,overlay.width,overlay.height);
    if(work.width)display.drawImage(work,0,0,overlay.width,overlay.height);
    const points=stroke?.points??vertices;
    if(!points.length)return;
    display.beginPath();
    points.forEach(([x,y],i)=>i?display.lineTo(x*sourceScale,y*sourceScale):display.moveTo(x*sourceScale,y*sourceScale));
    display.strokeStyle="white";display.lineWidth=3;display.stroke();
    display.strokeStyle="#243bb8";display.lineWidth=1.5;display.stroke();
    if(vertices.length)for(const [x,y] of vertices){
      display.beginPath();display.arc(x*sourceScale,y*sourceScale,4,0,2*Math.PI);display.fillStyle="#3044cb";display.fill();
    }
  }
  async function drawPreview(ticket) {
    try {
      const response=await api("mask-preview","POST",{paintingId:art.id,recipe});
      const bitmap=await createImageBitmap(response);
      if(ticket!==revision||!dialog.open){bitmap.close();return;}
      work.width=bitmap.width;work.height=bitmap.height;output.drawImage(bitmap,0,0);bitmap.close();
      const rgba=output.getImageData(0,0,work.width,work.height);
      let x0=work.width,y0=work.height,x1=0,y1=0;
      const thumb=document.createElement("canvas");
      thumb.width=work.width;thumb.height=work.height;
      const ctx=thumb.getContext("2d",{willReadFrequently:true});
      ctx.drawImage(source,0,0,work.width,work.height);
      const image=ctx.getImageData(0,0,work.width,work.height);
      for(let y=0;y<work.height;y++)for(let x=0;x<work.width;x++){
        const i=(y*work.width+x)*4,a=rgba.data[i];
        image.data[i+3]=a;
        rgba.data[i]=43;rgba.data[i+1]=70;rgba.data[i+2]=221;rgba.data[i+3]=a*.35;
        if(a>25){x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);}
      }
      output.putImageData(rgba,0,0);drawWorking();
      const width=x1-x0+1,height=y1-y0+1;
      preview.getContext("2d").clearRect(0,0,preview.width,preview.height);
      const valid=width>0&&height>0;
      if(valid){
        ctx.putImageData(image,0,0);
        const scale=Math.min(preview.width/width,preview.height/height);
        preview.getContext("2d").drawImage(thumb,x0,y0,width,height,(preview.width-width*scale)/2,
          (preview.height-height*scale)/2,width*scale,height*scale);
      }
      $("save").disabled=$("add").disabled=!valid;
      note(valid?"Mask ready.":"Draw a selection or choose a semantic mask.");
    }catch(error){if(ticket===revision)note(error.message);}
  }
  function update() {
    clearTimeout(timer);const ticket=++revision;
    $("save").disabled=$("add").disabled=true;
    $("undo").disabled=!undo.length;$("redo").disabled=!redo.length;
    polygon.disabled=vertices.length<3;
    $("semantic").value=recipe.semanticId??"";
    context.value=recipe.context??0;
    $("context-value").value=context.value+"%";
    context.disabled=!recipe.semanticId;
    timer=setTimeout(()=>drawPreview(ticket),140);
  }
  function addOperation(next) {
    mark();recipe.operations.push(next);vertices=[];stroke=null;update();drawWorking();
  }
  function finishPolygon() {
    if(vertices.length>=3)addOperation({tool:"polygon",points:vertices,subtract:$("subtract").checked});
  }
  overlay.addEventListener("pointerdown",event=>{
    event.preventDefault();
    if(tool.value==="pan"){
      pan={x:event.clientX,y:event.clientY,left:viewport.scrollLeft,top:viewport.scrollTop};
      overlay.setPointerCapture(event.pointerId);return;
    }
    const here=point(event);
    overlay.setPointerCapture(event.pointerId);
    if(tool.value==="polygon"){
      const nearest=vertices.findIndex(p=>Math.hypot(p[0]-here[0],p[1]-here[1])*sourceScale*zoom<11);
      if(event.altKey&&nearest>=0)vertices.splice(nearest,1);
      else if(nearest>=0)stroke={moving:nearest};
      else vertices.push(here);
      polygon.disabled=vertices.length<3;drawWorking();return;
    }
    const selected=tool.value,brush=selected==="restore"||selected==="erase";
    stroke={tool:brush?"brush":selected,points:["ellipse","rectangle"].includes(selected)?[here,here]:[here],
      subtract:selected==="erase"||(!brush&&$("subtract").checked),...(brush?{radius:Number($("brush").value)}:{})};
  });
  overlay.addEventListener("pointermove",event=>{
    if(pan){
      viewport.scrollLeft=pan.left+pan.x-event.clientX;viewport.scrollTop=pan.top+pan.y-event.clientY;return;
    }
    if(!stroke)return;
    const here=point(event);
    if(stroke.moving!=null)vertices[stroke.moving]=here;
    else if(["ellipse","rectangle"].includes(stroke.tool))stroke.points[1]=here;
    else if(stroke.points.length<2500&&Math.hypot(here[0]-stroke.points.at(-1)[0],here[1]-stroke.points.at(-1)[1])>=2)
      stroke.points.push(here);
    drawWorking();
  });
  overlay.addEventListener("pointerup",()=>{
    pan=null;
    if(stroke?.tool)addOperation(stroke);
    else stroke=null;
  });
  overlay.addEventListener("pointercancel",()=>{stroke=null;pan=null;drawWorking();});
  polygon.onclick=finishPolygon;
  $("semantic").onchange=()=>{mark();recipe={semanticId:$("semantic").value||null,context:0,operations:[]};vertices=[];update();drawWorking();};
  context.onchange=()=>{mark();recipe.context=Number(context.value);update();};
  context.oninput=()=>{$("context-value").value=context.value+"%";};
  $("undo").onclick=()=>{if(undo.length){redo.push(recipe);recipe=undo.pop();update();}};
  $("redo").onclick=()=>{if(redo.length){undo.push(recipe);recipe=redo.pop();update();}};
  $("reset").onclick=()=>{mark();recipe={operations:[]};vertices=[];update();};
  $("invert").onclick=()=>addOperation({tool:"invert"});
  $("zoom").oninput=()=>{zoom=Number($("zoom").value)/100;syncSize();};
  $("cancel").onclick=()=>dialog.close();
  dialog.addEventListener("close",()=>{++revision;clearTimeout(timer);});
  async function save(add) {
    if(pending)return;
    try{
      $("save").disabled=$("add").disabled=true;note("Saving mask and measuring recommendations…");
      const operations=recipe.operations;
      const method=recipe.full&&!operations.length?"whole":recipe.semanticId?(recipe.context?"contextual":"semantic"):
        new Set(operations.map(x=>x.tool)).size===1&&operations.at(-1).tool!=="invert"?operations.at(-1).tool:"mixed";
      pending=api("assets","POST",{schema:"studio.fragment/v1",paintingId:art.id,name:$("name").value,
        tags:$("tags").value.split(",").map(x=>x.trim()).filter(Boolean),origin:"manual",
        cuttingMethod:method,parentId:asset?.id??null,recipe,spatialRole:$("role").value});
      const record=await pending;
      await saved(record,add);dialog.close();report("Saved "+record.name+".");
    }catch(error){note(error.message);$("save").disabled=$("add").disabled=false;}
    finally{pending=null;}
  }
  $("save").onclick=()=>save(false);$("add").onclick=()=>save(true);
  return {
    async open(paintingId,{record=null,semanticId=null,whole=false}={}) {
      const ticket=++revision;
      art=await api("paintings/"+paintingId);
      source=await loadImage(art.original);
      if(ticket!==revision)return;
      asset=record;
      recipe=record?.recipe?structuredClone(record.recipe):
        {operations:[],semanticId:semanticId??null,context:0,full:whole};
      undo=[];redo=[];stroke=null;vertices=[];pan=null;zoom=1;work.width=1;
      $("title").textContent=art.title;$("byline").textContent=art.artist+" · "+art.id+" · "+art.dimensions.join(" × ");
      $("name").value=record?.name??(art.title+(whole?" — Background":" — New cutout"));
      $("tags").value=record?.tags?.join(", ")??(art.semantic.find(x=>x.id===semanticId)?.tag??art.category);
      $("role").value=record?.spatialRole??(whole?"background":"");
      $("semantic").replaceChildren(new Option("No semantic starting mask",""),...art.semantic.map(r=>new Option(r.tag+" · "+r.id,r.id)));
      $("zoom").value=100;tool.value="lasso";$("subtract").checked=false;
      sourceScale=Math.min(900/art.dimensions[0],620/art.dimensions[1],1);
      view.width=overlay.width=Math.round(art.dimensions[0]*sourceScale);
      view.height=overlay.height=Math.round(art.dimensions[1]*sourceScale);
      view.getContext("2d").drawImage(source,0,0,view.width,view.height);
      syncSize();viewport.scrollTo(0,0);drawWorking();
      if(!dialog.open)dialog.showModal();update();
    },
  };
}
