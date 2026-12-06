import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {writeFile,mkdir} from "node:fs/promises";
import {chromium} from "./phase06-build/node_modules/playwright-core/index.mjs";

const studio="D:/桌面/skills/workflow demo/Local Reference Studio";
const server=spawn("LOCAL_HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe",
  [studio+"/serve-local.py","--port","0","--no-open"],{stdio:["ignore","pipe","pipe"],windowsHide:true});
server.stderr.on("data",p=>{const t=String(p);if(!t.startsWith("127.0.0.1"))process.stderr.write(t)});
const host=await new Promise((resolve,reject)=>{
  const timeout=setTimeout(()=>{server.kill();reject(new Error("Studio startup timeout"));},18000);
  server.on("error",reject);
  server.once("exit",code=>{clearTimeout(timeout);reject(new Error("Studio exited "+code));});
  server.stdout.on("data",chunk=>{
    const url=String(chunk).match(/http:\/\/127\.0\.0\.1:\d+/);
    if(url){clearTimeout(timeout);resolve(url[0]);}
  });
});
const request=async(path,method="GET",body)=>{
  const response=await fetch(host+"/api/"+path,{method,...(body?{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
  assert.ok(response.ok,path+": "+response.status);
  return response;
};
let browser;
try{
  const projects=await (await request("projects")).json();
  const imported=projects.filter(project=>/^project_layered_validation_\d\d$/.test(project.id)).sort((a,b)=>a.id.localeCompare(b.id));
  assert.equal(imported.length,20);
  assert.ok(projects.some(project=>project.name==="Harbour through a Painted Window"));
  const records=await (await request("assets")).json();
  const assets=records.filter(row=>row.importBatch==="studio-validation-20-layered-collages/v1");
  assert.equal(assets.length,128);
  const mask=await request("mask-preview","POST",{paintingId:assets[0].painting_id,recipe:assets[0].recipe});
  assert.ok((await mask.arrayBuffer()).byteLength>150);
  browser=await chromium.launch({headless:true,args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
  const page=await browser.newPage({viewport:{width:1380,height:1000}});
  page.setDefaultTimeout(18000);
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("response",r=>{if(r.status()>=400)errors.push(r.status()+" "+r.url());});
  page.on("dialog",d=>d.accept());
  await page.goto(host+"/studio/");
  const $=id=>page.locator("#"+id);
  await page.waitForFunction(()=>!document.querySelector("#export-collage").disabled);
  const rows=[];
  for(const p of imported){
    const stored=await (await request("projects/"+p.id)).json();
    const previous=errors.length;
    await page.goto(host+"/studio/?project="+p.id,{waitUntil:"domcontentloaded"});
    await page.waitForFunction(()=>!document.querySelector("#generate-spatial").disabled);
    await page.waitForFunction(({name,layers})=>document.querySelector("#project-name").textContent===name&&
      document.querySelector("#layer-list").children.length===layers,{name:p.name,layers:p.layers});
    await $("generate-spatial").click();
    await page.waitForFunction(n=>document.querySelector("#spatial-status").textContent.startsWith(n+" collage layers translated"),p.layers);
    assert.equal(await page.locator(".composition-reference-card").count(),p.layers,p.name);
    assert.equal(await $("composition-primary").inputValue(),stored.spatial.composition.parameters.primary,p.name);
    assert.ok(await page.locator("#spatial-viewport canvas").isVisible());
    assert.deepEqual(errors.slice(previous),[]);
    rows.push({project:p.name,layers:p.layers,prototype:stored.spatial.composition.parameters.primary});
    console.log(p.name+" verified, "+p.layers+" layers");
  }
  assert.deepEqual(errors,[]);
  await mkdir("work/layered-import-tools",{recursive:true});
  await writeFile("work/layered-import-tools/verification.json",JSON.stringify({rows,assets:assets.length,errors},null,2)+"\n");
  console.log("20 installed projects opened and regenerated in 3D, 128 assets registered, original sample preserved.");
}finally{
  try{await browser?.close();}finally{server.kill();}
}

