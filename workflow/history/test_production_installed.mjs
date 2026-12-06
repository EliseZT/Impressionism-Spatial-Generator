import {chromium} from "./phase06-build/node_modules/playwright-core/index.mjs";
import {spawn} from "node:child_process";
import assert from "node:assert/strict";
const studio="D:/桌面/skills/workflow demo/Local Reference Studio";
const process=spawn("LOCAL_HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe",
 [studio+"/serve-local.py","--port","0","--no-open"],{stdio:["ignore","pipe","ignore"],windowsHide:true});
let browser;
try{
 const host=await new Promise((done,fail)=>{
   const timer=setTimeout(()=>fail(new Error("Production server did not start.")),14000);
   process.once("exit",code=>{clearTimeout(timer);fail(new Error("Server exited "+code));});
   process.stdout.on("data",part=>{const url=String(part).match(/http:\/\/127\.0\.0\.1:\d+/);if(url){clearTimeout(timer);done(url[0]);}});
 });
 browser=await chromium.launch({headless:true,args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
 const page=await browser.newPage({viewport:{width:1380,height:990}});
 const errors=[];
 page.on("pageerror",error=>errors.push(error.message));
 for(const [id,layers,prototype] of [
   ["project_production_holdout_p06",4,"P06"],["project_layered_validation_20",7,"P04"],
 ]){
   await page.goto(host+"/studio/?project="+id,{waitUntil:"domcontentloaded"});
   await page.waitForFunction(()=>!document.querySelector("#generate-spatial").disabled);
   assert.equal(await page.locator("#layer-list li").count(),layers);
   await page.locator("#generate-spatial").click();
   await page.waitForFunction(n=>document.querySelector("#spatial-status").textContent.startsWith(n+" collage layers translated"),layers);
   assert.equal(await page.locator("#composition-primary").inputValue(),prototype);
   assert.equal(await page.locator(".composition-reference-card").count(),layers);
 }
 await page.goto(host+"/credits/");
 await page.waitForFunction(()=>document.querySelector("#credit-count").textContent==="300 records");
 assert.deepEqual(errors,[]);
 console.log("Cold-start smoke test on D: reopened a saved holdout and a prior layered study, generated both geometries, and loaded credits.");
}finally{try{await browser?.close();}finally{process.kill();}}
