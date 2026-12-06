import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {chromium} from "./phase06-build/node_modules/playwright-core/index.mjs";

const studio="D:/桌面/skills/workflow demo/Local Reference Studio";
const server=spawn("LOCAL_HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe",
 [studio+"/serve-local.py","--port","0","--no-open"],{stdio:["ignore","pipe","ignore"],windowsHide:true});
let browser;
try{
 const host=await new Promise((done,fail)=>{
   const timer=setTimeout(()=>fail(new Error("Installed Studio startup timed out.")),15000);
   server.once("exit",code=>{clearTimeout(timer);fail(new Error("Installed Studio exited "+code));});
   server.stdout.on("data",part=>{
     const url=String(part).match(/http:\/\/127\.0\.0\.1:\d+/);if(url){clearTimeout(timer);done(url[0]);}
   });
 });
 browser=await chromium.launch({headless:true,args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
 const page=await browser.newPage({viewport:{width:1440,height:1020}});
 const errors=[];
 page.on("pageerror",error=>errors.push(error.message));
 await page.goto(host+"/studio/",{waitUntil:"domcontentloaded"});
 await page.waitForFunction(()=>!document.querySelector("#export-collage").disabled);
 const projects=await page.evaluate(async()=>fetch("/api/projects").then(r=>r.json()));
 assert.equal(projects.filter(row=>row.id.startsWith("project_full_collection_")).length,30);
 assert.ok(projects.some(row=>row.id==="project_layered_validation_20"));

 await page.locator("#project-open").click();
 const row=page.locator(".project-row").filter({hasText:"Collection-01 · The Apricot Tide"});
 await row.getByRole("button",{name:"Open",exact:true}).click();
 await page.waitForFunction(()=>document.querySelector("#project-name").textContent.includes("The Apricot Tide"));
 for(const [id,layers,prototype] of [
   ["project_full_collection_01",7,"P08"],["project_full_collection_30",7,"P06"],
 ]){
   await page.goto(host+"/studio/?project="+id,{waitUntil:"domcontentloaded"});
   await page.waitForFunction(()=>!document.querySelector("#generate-spatial").disabled);
   assert.equal(await page.locator("#layer-list li").count(),layers);
   await page.locator("#generate-spatial").click();
   await page.waitForFunction(n=>document.querySelector("#spatial-status").textContent.startsWith(n+" collage layers translated"),layers);
   assert.equal(await page.locator("#composition-primary").inputValue(),prototype);

   assert.equal(await page.locator(".composition-reference-card").count(),layers);
   assert.equal(await page.locator("#spatial-display").inputValue(),"artistic");
 }
 assert.deepEqual(errors,[]);
 console.log("Installed Studio lists 30 new projects, preserved earlier works, and reopened the first and last collection projects in 3D.");
}finally{try{await browser?.close();}finally{server.kill();}}


