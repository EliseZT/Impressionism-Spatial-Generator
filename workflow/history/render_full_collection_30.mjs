import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {mkdir,readFile,writeFile,stat} from "node:fs/promises";
import {resolve,join} from "node:path";
import {chromium} from "./phase06-build/node_modules/playwright-core/index.mjs";
const work=resolve("work/full-collection-30");
const studio="D:/桌面/skills/workflow demo/Local Reference Studio";
const runtime="LOCAL_HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe";
const protocol=JSON.parse(await readFile(join(work,"protocol.json"),"utf8"));
const output=join(work,"Results");
for(const folder of ["Collages","Renders","Scenes","Diagnostics"])await mkdir(join(output,folder),{recursive:true});
const requested=new Set(process.argv.slice(2));
const cases=protocol.scenes.filter(row=>!requested.size||requested.has(row.id));
let stored=[];
try{stored=JSON.parse(await readFile(join(output,"verification-results.json"),"utf8")).cases;}
catch(error){if(error.code!=="ENOENT")throw error;}
const results=new Map(stored.map(row=>[row.id,row]));

const server=spawn(runtime,[studio+"/serve-local.py","--port","0","--no-open","--storage",join(work,"studio-data")],
 {stdio:["ignore","pipe","pipe"],windowsHide:true});
let diagnostic="";
server.stderr.on("data",output=>{diagnostic=(diagnostic+output).slice(-1600);});
let browser;
try{
 const host=await new Promise((done,fail)=>{
   const cutoff=setTimeout(()=>fail(new Error("Server startup timeout "+diagnostic)),15000);
   server.on("error",fail);
   server.once("exit",code=>{clearTimeout(cutoff);fail(new Error("Server exited "+code+" "+diagnostic));});
   server.stdout.on("data",line=>{const url=String(line).match(/http:\/\/127\.0\.0\.1:\d+/);if(url){clearTimeout(cutoff);done(url[0]);}});
 });
 browser=await chromium.launch({headless:true,args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
 const page=await browser.newPage({viewport:{width:1460,height:1120},deviceScaleFactor:1,acceptDownloads:true});
 page.setDefaultTimeout(24000);
 let errors=[];
 page.on("pageerror",error=>errors.push(error.message));
 page.on("response",response=>{if(response.status()>=400)errors.push(response.status()+" "+response.url());});
 const $=id=>page.locator("#"+id);
 async function pull(id,path){
   const event=page.waitForEvent("download");
   await $(id).click();
   await (await event).saveAs(path);
   return JSON.parse(await readFile(path,"utf8"));
 }
 async function report(){
   await writeFile(join(output,"verification-results.json"),JSON.stringify({browser:browser.version(),
    cases:[...results.values()].sort((a,b)=>a.id.localeCompare(b.id))},null,2)+"\n");
 }
 for(const test of cases){
   errors=[];
   const start=performance.now();
   try{
     await page.goto(host+"/studio/?project="+test.projectId,{waitUntil:"domcontentloaded"});
     await page.waitForFunction(()=>!document.querySelector("#export-collage").disabled);
     assert.equal(await page.locator("#layer-list li").count(),test.layers.length);
     await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
     const image=await page.locator("#artboard .lower-canvas").evaluate(node=>node.toDataURL("image/png"));
     const png=Buffer.from(image.split(",")[1],"base64");
     assert.ok(png.length>25000,test.id+" empty collage");
     await writeFile(join(output,"Collages",test.id+"-collage.png"),png);
     const collage=await pull("export-collage",join(output,"Scenes",test.id+"-collage.json"));
     assert.deepEqual(collage.layers.map(layer=>layer.fragmentId),test.layers);
     assert.ok(collage.layers.length>=6);
     assert.equal(new Set(collage.layers.map(layer=>layer.paintingId)).size,test.layers.length);
     assert.ok(collage.layers.filter(l=>Math.abs(l.transform.angleDegrees)>2).length>=4);
     assert.ok(collage.layers.every(l=>l.compositionReference?.coverage>=.5));
     await $("generate-spatial").click();
     await page.waitForFunction(n=>document.querySelector("#spatial-status").textContent.startsWith(n+" collage layers translated"),test.layers.length);
     assert.equal(await $("composition-primary").inputValue(),test.prototype);
     assert.equal(await page.locator(".composition-reference-card").count(),test.layers.length);
     await $("spatial-camera").selectOption("Orthographic");
     await $("spatial-display").selectOption("artistic");
     await $("spatial-art-preset").selectOption("hybrid");
     const scene=await pull("spatial-export",join(output,"Scenes",test.id+"-scene.json"));
     assert.equal(scene.geometry.spatialSkeleton.topology,test.prototype);
     assert.equal(scene.geometry.validation.detached,0);
     assert.ok(scene.geometry.elements.every(e=>[...e.position,...e.scale,...e.rotation].every(Number.isFinite)));
     assert.ok(scene.navigation.verifiedGroundRoute,"Ground route is blocked.");
     assert.deepEqual(scene.composition.modules.map(m=>m.referenceId),collage.layers.map(l=>l.compositionReference.id));
     assert.ok(scene.artistic.elements.some(e=>e.surface==="source"));
     await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
     const renderPath=join(output,"Renders",test.id+"-artistic-render.png");
     await page.locator("#spatial-viewport canvas").screenshot({path:renderPath,animations:"disabled"});
     const renderBytes=(await stat(renderPath)).size;
     assert.ok(renderBytes>16000);
     await $("project-save").click();
     await page.waitForFunction(()=>document.querySelector("#project-status").textContent==="Saved");
     if(Number(test.id.slice(-2))%6===0){
       await $("sound-toggle").click();
       await page.waitForFunction(()=>document.querySelector("#sound-status").textContent.includes("active sound"));
       await $("sound-toggle").click();
     }
     assert.deepEqual(errors,[]);
     results.set(test.id,{...test,layers:test.layers.length,status:"passed",geometryElements:scene.geometry.elements.length,
       routeClear:true,artisticFrameBytes:renderBytes,ms:Math.round(performance.now()-start)});
     console.log(test.id+" PASS · "+test.title+" · "+scene.geometry.elements.length+" elements");
   }catch(error){
     results.set(test.id,{...test,status:"failed",error:error.message,errors:[...errors]});
     console.log(test.id+" FAIL "+error.message);
     await page.screenshot({path:join(output,"Diagnostics",test.id+"-failure.png"),timeout:3000}).catch(()=>{});
   }
   await report();
 }
 const failed=protocol.scenes.filter(test=>results.get(test.id)?.status!=="passed");
 if(failed.length){
   console.log("Incomplete:",failed.map(r=>r.id).join(", "));
   process.exitCode=1;
 }else console.log("30/30 passed and saved with browser collage and 3D PNG exports.");
}finally{
 try{await browser?.close();}finally{server.kill();}
}
