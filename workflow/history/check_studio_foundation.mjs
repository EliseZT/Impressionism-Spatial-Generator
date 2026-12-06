import {chromium} from "./phase06-build/node_modules/playwright-core/index.mjs";
import assert from "node:assert/strict";
import {mkdir,readFile,writeFile} from "node:fs/promises";

const host="http://127.0.0.1:8874";
const folder="work/studio-foundation-review";
await mkdir(folder,{recursive:true});
async function request(path,method="GET",body) {
  const response=await fetch(host+"/api/"+path,{method,...(body?{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
  const data=await response.json();
  assert.ok(response.ok,JSON.stringify(data));return data;
}
const browser=await chromium.launch({headless:true,args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
const page=await browser.newPage({viewport:{width:1480,height:1080},acceptDownloads:true});
let errors=[];
page.on("pageerror",error=>errors.push(error.message));
page.on("response",r=>{if(r.status()>=400)errors.push(r.status()+" "+r.url());});
page.on("dialog",async dialog=>{if(dialog.type()==="prompt")await dialog.accept("Semantic workflow check");else await dialog.accept()});
const btn=id=>page.locator("#"+id);
async function ready(){await page.waitForFunction(()=>!document.querySelector("#export-collage").disabled);}
async function download(id,path){
 const next=page.waitForEvent("download");
 await btn(id).click();
 await (await next).saveAs(path);
 return JSON.parse(await readFile(path,"utf8"));
}
async function geo(path){
 await btn("generate-spatial").click();
 await page.waitForFunction(()=>document.querySelector("#spatial-status").textContent.includes("translated into spatial geometry."));
 const scene=await download("spatial-export",path);
 assert.ok(scene.geometry.elements.length>0);
 return scene;
}
try {
 await page.goto(host+"/studio/");
 await ready();
 await btn("clear-canvas").click();
 await page.locator(".library-item[data-fragment]").first().click();
 await btn("layer-rotation").fill("27");await btn("layer-rotation").press("Tab");
 await btn("studio-reference").selectOption({index:1});
 assert.ok(await btn("studio-audio").locator("option").count()>1);
 await btn("studio-audio").selectOption({index:1});
 await geo(folder+"/Existing Semantic Scene.json");
 console.log("A: existing semantic fragment, transform, reference, sound and 3D passed");

 await page.locator('[data-library="original"]').click();
 await btn("studio-search").fill("painting_004");
 const row=page.locator(".asset-card").filter({hasText:"The Beach at Sainte-Adresse"}).first();
 await row.getByRole("button",{name:"Cut fragment"}).click();
 await btn("fragment-semantic").selectOption("painting_004_sem_001");
 await btn("fragment-context").fill("9");
 await btn("fragment-context").dispatchEvent("change");
 await btn("fragment-name").fill("Blue boat with beach and reflections");
 await btn("fragment-tags").fill("boat, water");
 await btn("fragment-role").selectOption("midground");
 await btn("fragment-add").click();
 await page.waitForFunction(()=>document.querySelector("#studio-status").textContent.startsWith("Saved Blue boat"));
 const assets=await request("assets");
 const manual=assets.find(row=>row.name==="Blue boat with beach and reflections");
 assert.ok(manual?.recipe.context===9&&manual.matches.weighted.length===5&&manual.audio.length>0);
 assert.equal(manual.audio[0].score,undefined);
 const ctrl=await request("paintings/painting_004");
 assert.deepEqual(manual.sourceDimensions,ctrl.dimensions);
 const mask=await fetch(host+"/"+manual.mask);
 assert.ok(mask.ok&&(await mask.arrayBuffer()).byteLength>1000);
 console.log("B: browser selected the original boat mask, expanded surrounding pixels, saved PNG and received real visual matches and labeled audio suggestions");

 await btn("project-save").click();
 await page.waitForFunction(()=>document.querySelector("#project-status").textContent==="Saved");
 const saved=(await request("projects")).find(r=>r.name==="Semantic workflow check");
 assert.ok(saved);
 await page.reload();await ready();
 await page.waitForFunction(()=>document.querySelector("#layer-list").children.length===2);
 await page.locator('[data-library="manual"]').click();
 await page.locator(".asset-card").filter({hasText:manual.name}).getByRole("button",{name:"Edit mask"}).click();
 await page.waitForFunction(()=>document.querySelector("#fragment-context").value==="9");
 await btn("fragment-name").fill("Boat and reflection — wider border");
 await btn("fragment-context").fill("12");await btn("fragment-context").dispatchEvent("change");
 await btn("fragment-save").click();
 await page.waitForFunction(()=>document.querySelector("#studio-status").textContent.startsWith("Saved Boat and reflection"));
 const revision=(await request("assets")).find(a=>a.parentId===manual.id);
 assert.equal(revision.version,2);
 assert.equal((await request("projects/"+saved.id)).collage.layers[1].fragmentId,manual.id);
 console.log("C/H: refresh and original-mask editing passed; previous project keeps the original fragment version");

 async function curate({id,name,tags,method,points,role,subtract=[]}){
   const art=await request("paintings/"+id);
   const toPixels=pts=>pts.map(([x,y])=>[Math.floor(x*(art.dimensions[0]-1)),Math.floor(y*(art.dimensions[1]-1))]);
   return request("assets","POST",{schema:"studio.fragment/v1",paintingId:id,name,tags,origin:"codex",
     spatialRole:role,cuttingMethod:method,recipe:{
       operations:[{tool:method,points:toPixels(points)},...subtract.map(points=>({tool:"polygon",points:toPixels(points),subtract:true}))],
     }});
 }
 const plane=await curate({id:"painting_014",name:"The coast beyond the waterline",tags:["water","sky_cloud"],method:"polygon",role:"background",
   points:[[.015,.02],[.97,.02],[.98,.73],[.83,.79],[.66,.72],[.47,.81],[.27,.73],[.01,.86]]});
 const surging=await curate({id:"painting_024",name:"Surf with a broken lower edge",tags:["water","wind"],method:"lasso",role:"foreground",
   points:[[.01,.46],[.1,.36],[.22,.32],[.34,.4],[.45,.29],[.58,.25],[.69,.32],[.8,.38],[.94,.34],[.98,.43],[.98,.98],[.01,.98]]});
 const gate=await curate({id:"painting_005",name:"Foliage around a torn opening",tags:["tree","vegetation"],method:"polygon",role:"portal",
   points:[[.04,.19],[.23,.12],[.38,.045],[.68,.09],[.91,.23],[.97,.52],[.91,.77],[.72,.96],[.54,.89],[.33,.96],[.08,.74],[.015,.51]],
   subtract:[[[.18,.39],[.35,.22],[.57,.21],[.75,.32],[.79,.50],[.71,.72],[.51,.77],[.26,.69]]]});
 const opening=await curate({id:"painting_012",name:"Waterloo Bridge in the opening",tags:["water","structure"],method:"ellipse",role:"primary focal point",
   points:[[.02,.03],[.94,.98]]});
 const anchor=await curate({id:"painting_016",name:"Warm reflection counterweight",tags:["water","abstract_region"],method:"lasso",role:"connector",
   points:[[.03,.23],[.19,.13],[.42,.21],[.58,.08],[.76,.19],[.96,.1],[.92,.75],[.70,.92],[.4,.78],[.23,.68],[.025,.91]]});
 const data=await fetch(host+"/data/atlas.json").then(r=>r.json());
 const sem=data.find(row=>row.category==="boat"&&row.painting_id==="painting_017");
 assert.ok(sem);
 const semDims=await page.evaluate(async src=>{const im=new Image();im.src=src;await im.decode();return [im.naturalWidth,im.naturalHeight];},"/"+sem.asset);
 const positions=[
   [plane,468,263,950,-4,1],
   [opening,557,303,420,8,1],
   [gate,550,301,476,8,1],
   [surging,470,577,1000,4,1],
   [manual,270,422,290,-13,.98],
   [anchor,780,524,151,-17,1],
   [{...sem,dimensions:semDims},734,362,119,12,1],
 ];
 const layers=positions.map(([record,centerX,centerY,width,angleDegrees,opacity],index)=>{
   const [w,h]=record.dimensions,ref=record.matches.weighted[0],sound=record.audio[1]??record.audio[0];
   return {instanceId:"harbour-layer-"+index,fragmentId:record.id,fragmentVersion:record.version??1,sourceDimensions:{width:w,height:h},
     category:record.category,paintingId:record.painting_id,sourceAsset:"/"+record.asset,crop:{x:0,y:0,width:w,height:h},
     transform:{centerX,centerY,scaleX:width/w,scaleY:width/w,angleDegrees,opacity},visible:true,locked:index===0,zIndex:index,
     group:index===1||index===2?"Portal":"",spatialRole:record.spatialRole??"",
     compositionReference:ref?{id:ref.id}:null,audioRecommendation:sound?{id:sound.id}:null};
 });
 const project=await request("projects","POST",{schema:"studio.project/v1",name:"Harbour through a Painted Window",creationMethod:"codex",
   collage:{schema:"inhabiting-perception.collage/v1",canvas:{width:960,height:680,background:"#f8f7f1"},layers}});
 await page.goto(host+"/studio/?project="+project.id);await ready();
 assert.equal(await page.locator("#layer-list li").count(),7);
 await page.locator('[data-library="ai"]').click();
 assert.ok(await page.locator(".asset-card").filter({hasText:gate.name}).count()===1);
 await page.locator("h1").scrollIntoViewIfNeeded();
 await page.screenshot({path:folder+"/Studio Page.png"});
 await page.locator("#artboard .lower-canvas").screenshot({path:folder+"/Harbour Through a Painted Window.png"});
 const scene=await geo(folder+"/Harbour Scene.json");
 assert.deepEqual(scene.composition.modules.map(r=>r.fragmentId),layers.map(r=>r.fragmentId));
 assert.equal(await page.locator(".composition-reference-card").count(),7);
 assert.equal(scene.collage.layers.filter(row=>row.audioRecommendation).length,7);
 assert.ok(scene.soundscape.emitters.some(e=>e.sound?.origin==="Screened category suggestion"));
 await btn("spatial-display").selectOption("artistic");
 await btn("spatial-art-preset").selectOption("hybrid");
 await btn("spatial-camera").selectOption("Orthographic");
 await page.waitForTimeout(500);
 await page.locator("#spatial-viewport canvas").screenshot({path:folder+"/Harbour Spatial Render.png"});
 await btn("project-save").click();
 await page.waitForFunction(()=>document.querySelector("#project-status").textContent==="Saved");
 const after=await request("projects/"+project.id);
 assert.equal(after.spatial.review.display,"artistic");
 assert.equal(after.collage.layers[0].locked,true);
 assert.equal(after.collage.layers[2].group,"Portal");
 assert.equal(after.collage.layers.length,7);
 const next=await request("projects","POST",{...after,name:"Independent reuse check",
   collage:{...after.collage,layers:[{...after.collage.layers[4],zIndex:0,transform:{...after.collage.layers[4].transform,centerX:142,angleDegrees:30}}]}});
 await request("projects/"+next.id,"PATCH",{archived:true});
 assert.ok((await request("assets/"+manual.id)).id===manual.id);
 assert.equal((await request("projects/"+project.id)).collage.layers[4].transform.centerX,270);
 await writeFile(folder+"/verification.json",JSON.stringify({projectId:project.id,manualId:manual.id,versionId:revision.id,
   semanticProjectId:saved.id,layerIds:layers.map(row=>row.fragmentId),checked:["A","B","C (reload)","D","F","G","H"],errors},null,2));
 assert.deepEqual(errors,[]);
 console.log("D/F/G: reuse and archive checked; five Codex assets, manual crop and legacy semantic fragment stayed editable and generated a real scene");
} finally {await browser.close();}
