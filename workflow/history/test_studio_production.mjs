import {chromium} from "./phase06-build/node_modules/playwright-core/index.mjs";
import {spawn} from "node:child_process";
import {readFile,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import assert from "node:assert/strict";
import http from "node:http";

const dir=resolve("work/studio-production");
const sources="D:/桌面/skills/workflow demo";
const deployed=sources+"/Local Reference Studio";
const storage=resolve("work/studio-production-test-data");
const py="LOCAL_HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe";
const holdout=JSON.parse(await readFile(dir+"/holdout-verification.json","utf8"));
const baselineId="project_25e7d3b4859e4f16a5edaff829713490";

async function runServer(path,args,body){
 const process=spawn(py,[path+"/serve-local.py","--port","0","--no-open","--sources",sources,...args],
   {stdio:["ignore","pipe","pipe"],windowsHide:true});
 let stderr="";
 process.stderr.on("data",chunk=>{stderr=(stderr+chunk).slice(-4000);});
 try{
   const host=await new Promise((done,fail)=>{
     const timer=setTimeout(()=>fail(new Error("Python server startup timeout "+stderr)),15000);
     process.on("error",fail);
     process.once("exit",code=>{clearTimeout(timer);fail(new Error("Python server exited "+code+" "+stderr));});
     process.stdout.on("data",chunk=>{
       const match=String(chunk).match(/http:\/\/127\.0\.0\.1:\d+/);
       if(match){clearTimeout(timer);done(match[0]);}
     });
   });
   return await body(host);
 }finally{process.kill();}
}
async function api(host,path,method="GET",body){
 const buffer=body?Buffer.from(JSON.stringify(body)):null;
 return new Promise((done,fail)=>{
   const req=http.request(host+"/api/"+path,{method,agent:false,headers:buffer?{
     "Content-Type":"application/json","Content-Length":buffer.length,
   }:{}},res=>{
     const chunks=[];
     res.on("data",chunk=>chunks.push(chunk));
     res.on("error",fail);
     res.on("end",()=>{
       const text=Buffer.concat(chunks).toString();
       if(res.statusCode<200||res.statusCode>=300)return fail(new Error(path+" "+res.statusCode+" "+text));
       try{done(JSON.parse(text));}catch(error){fail(error);}
     });
   });
   req.setTimeout(15000,()=>req.destroy(new Error("Local API request timed out")));
   req.on("error",fail);
   req.end(buffer);
 });
}

const browser=await chromium.launch({headless:true,args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
const errors=[];
const timings={};
const cases=[];
async function sample(page,host,id,sound=false){
 const $=id=>page.locator("#"+id);
 const started=performance.now();
 await page.goto(host+"/studio/?project="+id,{waitUntil:"domcontentloaded"});
 await page.waitForFunction(()=>!document.querySelector("#generate-spatial").disabled);
 const openMs=performance.now()-started;
 const start=performance.now();
 await $("generate-spatial").click();
 await page.waitForFunction(()=>document.querySelector("#spatial-status").textContent.includes("collage layers translated"));
 const layers=await page.locator("#layer-list li").count();
 await page.waitForFunction(n=>document.querySelectorAll(".composition-reference-card").length===n,layers);
 const geometryMs=performance.now()-start;
 const route=await $("spatial-passage").textContent();
 assert.match(route,/route clear/);
 if(sound){
   await $("sound-toggle").click();
   await page.waitForFunction(()=>document.querySelector("#sound-status").textContent.includes("active sound"));
   await $("sound-toggle").click();
 }
 return {openMs:Math.round(openMs),geometryMs:Math.round(geometryMs),layers};
}
try{
 if(!process.env.STUDIO_SKIP_BASELINE){
   timings.baseline=await runServer(deployed,["--storage",storage],async host=>{
     const page=await browser.newPage({viewport:{width:1360,height:980}});
     const out=[];
     try{for(let i=0;i<3;i++)out.push(await sample(page,host,baselineId,false));}
     finally{await page.close();}
     return out;
   });
   console.log("Baseline",JSON.stringify(timings.baseline));
 }
 await runServer(dir,["--storage",storage],async host=>{
   const page=await browser.newPage({viewport:{width:1360,height:980}});
   page.setDefaultTimeout(26000);
   page.on("pageerror",e=>errors.push(e.message));
   try{
     timings.release=[];
     for(let i=0;i<3;i++)timings.release.push(await sample(page,host,baselineId,i===0));
     console.log("Release",JSON.stringify(timings.release));
     const projects=await api(host,"projects");
     assert.ok(projects.filter(x=>x.id.startsWith("project_layered_validation_")).length===20);
     for(const [i,b] of holdout.entries()){
       const collage=structuredClone(b.collage);
       for(const l of collage.layers)l.visible=true;
       const row=await api(host,"projects","POST",{schema:"studio.project/v1",name:"Production holdout "+b.primary,
         creationMethod:"codex",collage,spatial:{composition:{parameters:{primary:b.primary}}}});
       const run=await sample(page,host,row.id,i===4);
       assert.equal(run.layers,4);assert.equal(await page.locator("#composition-primary").inputValue(),b.primary);
       await page.locator("#project-save").click();
       await page.waitForFunction(()=>document.querySelector("#project-status").textContent==="Saved");
       const record=await api(host,"projects/"+row.id);
       assert.equal(record.collage.layers.length,4);assert.ok(record.preview);
       cases.push({...run,primary:b.primary,projectId:row.id});
       console.log(b.primary,"unseen paintings loaded, saved, reopened and generated");
     }
     await page.goto(host+"/studio/",{waitUntil:"domcontentloaded"});
     await page.waitForFunction(()=>!document.querySelector("#export-collage").disabled);
     await page.locator('[data-library="original"]').click();
     assert.equal(await page.locator("#library-list .asset-card").count(),48);
     await page.locator(".library-more").click();
     assert.equal(await page.locator("#library-list .asset-card").count(),96);
     const original=holdout[0].collage.layers[0].paintingId;
     await page.locator("#studio-search").fill(original);
     assert.equal(await page.locator("#library-list .asset-card").count(),1);
     await page.getByRole("button",{name:"Add background",exact:true}).click();
     await page.waitForFunction(id=>document.querySelector('[data-fragment="catalogue_'+id+'"]'),original);
     // A real archive scan measured the approved listening files, not the excluded voice/music set.
     const measured=await page.evaluate(async()=>{
       const list=await fetch("/data/audio.json").then(r=>r.json());
       const context=new OfflineAudioContext(1,16000,16000);
       const rows=[];
       for(const row of list.filter(r=>r.status==="active")){
         const r=await fetch("/"+row.asset);
         if(!r.ok)throw new Error(row.id+" audio file missing");
         const size=Number(r.headers.get("Content-Length"));
         const decoded=await context.decodeAudioData(await r.arrayBuffer());
         let energy=0,maximum=0,crossings=0,previous=0;
         const n=decoded.length;
         const data=decoded.getChannelData(0);
         for(let i=0;i<n;i++){
           const s=data[i];energy+=s*s;maximum=Math.max(maximum,Math.abs(s));
           if((s>=0)!==(previous>=0))crossings++;
           previous=s;
         }
         rows.push({id:row.id,asset:row.asset,category:row.category,bytes:size,
           previewSeconds:decoded.duration,rms:Math.sqrt(energy/n),peak:maximum,zeroCrossingsPerSecond:crossings/decoded.duration});
       }
       return rows;
     });
     assert.equal(measured.length,84);assert.ok(measured.every(r=>r.previewSeconds>2&&r.peak>0));
     await writeFile(dir+"/dist/data/audio-preview-measurements.json",JSON.stringify({
       source:"screened archive listening previews",sampleRateHz:16000,channel:0,measurements:measured},null,2)+"\n");
     await page.goto(host+"/credits/");
     await page.waitForFunction(()=>document.querySelector("#credit-count").textContent==="300 records");
     await page.locator("#credit-collection").selectOption("audio");
     assert.equal(await page.locator("#credit-count").textContent(),"84 records");
     assert.deepEqual(errors,[]);
   }finally{await page.close();}
 });
 await writeFile(dir+"/production-verification.json",JSON.stringify({cases,timings,errors},null,2)+"\n");
 console.log("Production browser checks and 84 approved audio media decodes passed.");
}finally{await browser.close();}
