import assert from "node:assert/strict";
import {chromium} from "./phase06-build/node_modules/playwright-core/index.mjs";
import {spawn} from "node:child_process";
const server=spawn("LOCAL_HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe",
 ["D:/桌面/skills/workflow demo/Local Reference Studio/serve-local.py","--port","0","--no-open"],
 {stdio:["ignore","pipe","inherit"],windowsHide:true});
const host=await new Promise((done,fail)=>{
 const timeout=setTimeout(()=>{server.kill();fail(new Error("Studio startup timeout"));},15000);
 server.once("error",fail);server.once("exit",code=>{clearTimeout(timeout);fail(new Error("Studio exited "+code));});
 server.stdout.on("data",chunk=>{const url=String(chunk).match(/http:\/\/127\.0\.0\.1:\d+/);if(url){clearTimeout(timeout);done(url[0]);}});
});
try {
const projects=await fetch(host+"/api/projects").then(r=>r.json());
const sample=projects.find(row=>row.name==="Harbour through a Painted Window");
assert.equal(sample.layers,7);
const browser=await chromium.launch({headless:true,args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
try {
 const page=await browser.newPage({viewport:{width:1380,height:1000}});
 const errors=[];
 page.on("pageerror",e=>errors.push(e.message));
 await page.goto(host+"/studio/?project="+sample.id);
 await page.waitForFunction(()=>!document.querySelector("#generate-spatial").disabled);
 assert.equal(await page.locator("#layer-list li").count(),7);
 await page.locator("#generate-spatial").click();
 await page.waitForFunction(()=>document.querySelector("#spatial-status").textContent.includes("7 collage layers translated"));
 assert.equal(await page.locator(".composition-reference-card").count(),7);
 assert.deepEqual(errors,[]);
 console.log("Installed D: Studio served the seven-layer sample and generated 3D with seven composition reference cards.");
} finally { await browser.close(); }

} finally {server.kill();}
