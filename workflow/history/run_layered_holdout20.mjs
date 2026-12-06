import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import {resolve,join,extname,sep} from "node:path";
import {performance} from "node:perf_hooks";
import {chromium} from "./phase06-build/node_modules/playwright-core/index.mjs";

const work=resolve("work/studio-holdout-layered-20"),root=join(work,"dist");
const out=resolve("outputs/Studio Validation - 20 Layered Collages");
const protocol=JSON.parse(await readFile(join(work,"protocol.json"),"utf8"));
for(const folder of ["Collages","Renders","Scenes","Diagnostics"])await mkdir(join(out,folder),{recursive:true});
const tests=protocol.scenes;
assert.equal(new Set(tests.flatMap(scene=>scene.layers.map(layer=>layer.id))).size,tests.reduce((sum,scene)=>sum+scene.layers.length,0));

const mime={".html":"text/html",".js":"text/javascript",".mjs":"text/javascript",".json":"application/json",
  ".css":"text/css",".webp":"image/webp",".png":"image/png",".ogg":"audio/ogg",".jpg":"image/jpeg"};
// The fixture calls Studio's own Fabric placement helpers. The HTTP-only hook is never added to the on-disk site.
const fixture=`
window.__holdoutFixture={
  count:()=>canvas.getObjects().length,
  compose:async (caseId,placements)=>{
    if(!studioReady||canvas.getObjects().length)throw new Error("The canvas must be ready and empty.");
    for(const [i,preset] of placements.entries()){
      const original=available.get(preset.id);
      if(!original)throw new Error("Unknown held-out fragment "+preset.id);
      const tile=await addFragment(original,preset);
      states.get(tile).instanceId=caseId+"-layer-"+String(i+1).padStart(2,"0");
    }
    canvas.discardActiveObject();stillReady();collageChanged();canvas.renderAll();
    return canvas.toDataURL({format:"png",multiplier:1});
  },
};
`;
const server=createServer(async (req,res)=>{
  const url=new URL(req.url,"http://localhost");
  if(url.pathname==="/favicon.ico"){res.writeHead(204).end();return;}
  const path=resolve(root,"."+url.pathname+(url.pathname.endsWith("/")?"index.html":""));
  if(!path.startsWith(root+sep)){res.writeHead(403).end();return;}
  try{
    let body=await readFile(path);
    if(url.pathname==="/assets/studio.js")body=Buffer.concat([body,Buffer.from(fixture)]);
    res.writeHead(200,{"Content-Type":mime[extname(path)]??"application/octet-stream","Cache-Control":"no-store"}).end(body);
  }catch(error){res.writeHead(404).end("Not found");}
});
await new Promise((done,fail)=>{server.on("error",fail);server.listen(0,"127.0.0.1",done);});
const origin="http://127.0.0.1:"+server.address().port;
const browser=await chromium.launch({headless:true,args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
const results=[];
const errors=[];
try{
  const page=await browser.newPage({viewport:{width:1460,height:1120},acceptDownloads:true});
  page.setDefaultTimeout(20000);
  page.on("pageerror",e=>errors.push(e.message));
  page.on("console",e=>{if(e.type()==="error")errors.push(e.text());});
  page.on("response",res=>{if(res.status()>=400)errors.push(res.status()+" "+res.url());});
  await page.goto(origin+"/studio/");
  await page.waitForFunction(()=>!document.querySelector("#generate-spatial").disabled);
  console.log("Testing Studio over HTTP at "+origin+" on one continuous browser tab.");
  const byId=id=>page.locator("#"+id);
  const viewport=page.locator("#spatial-viewport canvas");
  async function pull(id,path){
    const pending=page.waitForEvent("download");
    await byId(id).click();
    const file=await pending;
    await file.saveAs(path);
    return JSON.parse(await readFile(path,"utf8"));
  }
  for(const [index,test] of tests.entries()){
    const start=performance.now(),before=errors.length;
    const collageFile=join(out,"Collages",test.id+"-collage.png");
    const geometryFile=join(out,"Scenes",test.id+"-scene.json");
    const renderFile=join(out,"Renders",test.id+"-artistic-render.png");
    try{
      const visibleCount=await page.evaluate(()=>window.__holdoutFixture.count());
      if(visibleCount)await byId("clear-canvas").click();
      await page.waitForFunction(()=>window.__holdoutFixture.count()===0);
      const collage=await page.evaluate(({id,layers})=>window.__holdoutFixture.compose(id,layers),test);
      assert.ok(collage.startsWith("data:image/png;base64,")&&collage.length>16000);
      await writeFile(collageFile,Buffer.from(collage.split(",")[1],"base64"));
      assert.equal(await page.locator("#layer-list li").count(),test.layers.length);
      const inputFile=join(out,"Scenes",test.id+"-collage.json");
      const input=await pull("export-collage",inputFile);
      assert.deepEqual(input.layers.map(layer=>layer.fragmentId),test.layers.map(layer=>layer.id));
      assert.ok(input.layers.length>=4);
      assert.equal(new Set(input.layers.map(layer=>layer.paintingId)).size,input.layers.length);
      const widths=input.layers.map(layer=>layer.crop.width*layer.transform.scaleX);
      const widthRatio=Math.max(...widths)/Math.min(...widths);
      const rotated=input.layers.filter(layer=>Math.abs(layer.transform.angleDegrees)>2).length;
      assert.ok(widthRatio>=2.2 && rotated>=2);
      assert.deepEqual(input.layers.map(layer=>layer.transform.angleDegrees),test.layers.map(layer=>layer.angle));
      const generated=performance.now();
      await byId("generate-spatial").click();
      await page.waitForFunction(n=>document.querySelector("#spatial-status").textContent.startsWith(n+" collage layers"),test.layers.length);
      await byId("composition-primary").selectOption(test.prototype);
      if(await byId("composition-apply").isEnabled())await byId("composition-apply").click();
      await byId("spatial-camera").selectOption("Orthographic");
      await byId("spatial-display").selectOption("artistic");
      await byId("spatial-art-preset").selectOption("hybrid");
      const scene=await pull("spatial-export",geometryFile);
      const generationMs=Math.round(performance.now()-generated);
      assert.equal(scene.geometry.spatialSkeleton.topology,test.prototype);
      assert.equal(scene.composition.modules.length,test.layers.length);
      assert.equal(scene.collage.layers.length,test.layers.length);
      assert.equal(await page.locator(".composition-reference-card").count(),test.layers.length);
      assert.deepEqual(scene.composition.modules.map(m=>m.referenceId),input.layers.map(l=>l.compositionReference.id));
      assert.ok(scene.geometry.elements.every(e=>[...e.position,...e.scale,...e.rotation].every(Number.isFinite)));
      assert.ok(scene.geometry.elements.length>=test.layers.length&&scene.geometry.elements.length<160);
      const present=new Set(scene.geometry.elements.flatMap(e=>e.source.sourceLayerIds??[e.source.layerId]));
      assert.ok(input.layers.every(l=>present.has(l.instanceId)));
      assert.ok(scene.navigation.verifiedGroundRoute);
      assert.equal(scene.geometry.validation.detached,0);
      assert.ok(scene.artistic.elements.some(e=>e.surface==="source"));
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
      const png=await viewport.screenshot({path:renderFile,animations:"disabled"});
      assert.ok(png.length>16000);
      await byId("spatial-walk").click();
      assert.equal(await byId("spatial-walk").getAttribute("aria-pressed"),"true");
      assert.equal(await byId("spatial-display").inputValue(),"artistic");
      if(index%4===0){
        const start=await byId("spatial-position").textContent();
        await page.keyboard.down("KeyW");
        try{await page.waitForFunction(p=>document.querySelector("#spatial-position").textContent!==p,start);}
        finally{await page.keyboard.up("KeyW");}
        await viewport.screenshot({path:join(out,"Diagnostics",test.id+"-walkthrough.png")});
      }
      await page.keyboard.press("Escape");
      assert.equal(await byId("spatial-orbit").getAttribute("aria-pressed"),"true");
      if(index%5===4){
        await byId("sound-toggle").click();
        await page.waitForFunction(()=>document.querySelector("#sound-status").textContent.includes("active sound"));
        await byId("sound-toggle").click();
      }
      assert.deepEqual(errors.slice(before),[]);
      const stats={case:test.id,title:test.title,prototype:test.prototype,layers:test.layers.length,
        widthRatio,rotated,approach:test.approach,paintingIds:[...new Set(input.layers.map(l=>l.paintingId))],elements:scene.geometry.summary.count,
        verifiedConnections:scene.geometry.validation.connections,
        clearanceAdjustments:scene.geometry.validation.heldForClearance,routeClear:scene.navigation.verifiedGroundRoute,
        sourceBrushwork:scene.artistic.elements.filter(e=>e.surface==="source").length,
        walked:index%4===0,artisticFrameBytes:png.length,stageMs:generationMs,totalMs:Math.round(performance.now()-start),
        status:"passed"};
      results.push(stats);
      console.log(`${test.id} PASS · ${stats.layers} layers · ${test.prototype} · ${stats.elements} elements · ${stats.stageMs} ms`);
    }catch(error){
      results.push({case:test.id,title:test.title,prototype:test.prototype,layers:test.layers.length,status:"failed",error:error.message,
        browserErrors:errors.slice(before)});
      await page.screenshot({path:join(out,"Diagnostics",test.id+"-failure.png")}).catch(()=>{});
      console.log(`${test.id} FAIL · ${error.message}`);
      if(await byId("spatial-walk").getAttribute("aria-pressed").catch(()=>null)==="true"){
        await byId("spatial-orbit").click().catch(()=>{});
      }
    }
    await writeFile(join(out,"verification-results.json"),JSON.stringify({browser:browser.version(),sameTab:true,
      cases:results,errors},null,2)+"\n");
  }
  await page.setViewportSize({width:390,height:850});
  await page.waitForFunction(()=>document.querySelector("#spatial-viewport canvas").width<450);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
  await writeFile(join(out,"verification-results.json"),JSON.stringify({browser:browser.version(),sameTab:true,
    mobileViewportWidth:390, cases:results,errors},null,2)+"\n");
  assert.equal(results.filter(r=>r.status==="passed").length,20);
  assert.deepEqual(errors,[]);
  console.log("20/20 cases passed, including all five prototypes and 390 px layout.");
}finally{await browser.close();server.close();}
