import assert from "node:assert/strict";
import {readFile,writeFile,mkdir} from "node:fs/promises";
import {resolve,join} from "node:path";
import {chromium} from "./phase06-build/node_modules/playwright-core/index.mjs";

const root=resolve("outputs/inhabiting-perception-phase-09");
await mkdir(root,{recursive:true});
const browser=await chromium.launch({headless:true});
try {
  const page=await browser.newPage({viewport:{width:1440,height:1230},acceptDownloads:true});
  const errors=[];
  page.on("pageerror",error=>errors.push(String(error)));
  page.on("response",response=>{if(response.status()>=400&&!response.url().endsWith("/favicon.ico")) errors.push(response.status()+" "+response.url());});
  const base="http://127.0.0.1:8769";
  await page.goto(base+"/studio/");
  await page.getByRole("button",{name:"Export JSON",exact:true}).waitFor();
  await page.waitForFunction(()=>document.querySelector("#export-collage").disabled===false);
  assert.equal(await page.locator(".upper-canvas").count(),1);
  assert.equal(await page.locator("#layer-list li").count(),4);
  assert.equal(await page.locator("#library-count").textContent(),"159 fragments");
  await page.screenshot({path:join(root,"collage-studio-preview.png")});

  async function exported() {
    const downloaded=page.waitForEvent("download");
    await page.getByRole("button",{name:"Export JSON",exact:true}).click();
    const file=await downloaded;
    assert.match(file.suggestedFilename(),/\.json$/);
    return JSON.parse(await readFile(await file.path(),"utf-8"));
  }
  const original=await exported();
  await writeFile(join(root,"starter-collage.json"),JSON.stringify(original,null,2)+"\n");
  assert.equal(original.engine.name,"Fabric.js");
  assert.equal(original.layers.length,4);
  const bridge=original.layers.find(layer=>layer.fragmentId==="painting_141_sem_001");
  assert.equal(bridge.compositionReference.id,"abstract_015");
  assert.equal(bridge.crop.width,bridge.sourceDimensions.width);
  const screen=await page.locator(".upper-canvas").boundingBox();
  const factor=screen.width/original.canvas.width;
  const center={x:screen.x+bridge.transform.centerX*factor,y:screen.y+bridge.transform.centerY*factor};
  await page.mouse.move(center.x,center.y);
  await page.mouse.down();
  await page.mouse.move(center.x+49,center.y+31,{steps:5});
  await page.mouse.up();
  const translated=(await exported()).layers.find(layer=>layer.instanceId===bridge.instanceId);
  assert.ok(translated.transform.centerX>bridge.transform.centerX+30);
  assert.ok(translated.transform.centerY>bridge.transform.centerY+15);
  const setNumber=async(id,value)=>{
    await page.locator(id).fill(String(value));
    await page.locator(id).press("Tab");
  };
  await setNumber("#layer-rotation",36);
  await setNumber("#layer-scale",88);
  await page.locator("#layer-opacity").focus();
  await page.keyboard.press("Home");
  for(let i=0;i<68;i++) await page.keyboard.press("ArrowRight");
  await page.getByRole("button",{name:"Crop",exact:true}).click();
  await page.getByRole("dialog").waitFor();
  await setNumber("#crop-x",12);
  await setNumber("#crop-y",5);
  await setNumber("#crop-w",150);
  await setNumber("#crop-h",36);
  await page.screenshot({path:join(root,"crop-preview.png")});
  await page.getByRole("button",{name:"Apply crop",exact:true}).click();
  await page.getByLabel("Composition reference",{exact:true}).selectOption({index:2});
  await page.getByLabel("Sound recommendation",{exact:true}).selectOption({index:2});
  await page.locator("#sound-detail audio").evaluate(node=>{node.preload="auto";node.load();});
  await page.waitForFunction(()=>document.querySelector("#sound-detail audio")?.readyState>=2);
  const audioCatalog=JSON.parse(await readFile("work/phase08-site/dist/data/audio.json","utf8"));
  const screened=new Set(audioCatalog.map(row=>row.id));
  const oldOrder=translated.zIndex;
  await page.getByRole("button",{name:"Forward",exact:true}).click();
  let changed=(await exported()).layers.find(layer=>layer.instanceId===bridge.instanceId);
  assert.equal(changed.zIndex,oldOrder+1);
  assert.equal(changed.transform.angleDegrees,36);
  assert.equal(changed.transform.scaleX,.88);
  assert.equal(changed.transform.opacity,.68);
  assert.deepEqual(changed.crop,{x:12,y:5,width:150,height:36,units:"source asset pixels"});
  assert.equal(changed.compositionReference.id,"abstract_181");
  assert.equal(changed.compositionReference.rank,2);
  assert.equal(changed.audioRecommendation.rank,2);
  assert.ok(screened.has(changed.audioRecommendation.id));
  await page.getByRole("button",{name:"Backward",exact:true}).click();
  changed=(await exported()).layers.find(layer=>layer.instanceId===bridge.instanceId);
  assert.equal(changed.zIndex,oldOrder);

  await page.getByLabel("Search",{exact:true}).fill("painting_072_abs_001");
  assert.equal(await page.locator("#library-count").textContent(),"1 fragment");
  await page.locator(".library-item").click();
  await page.waitForFunction(()=>document.querySelectorAll("#layer-list li").length===5);
  await page.getByRole("button",{name:"Delete",exact:true}).click();
  assert.equal((await exported()).layers.length,4);
  await page.getByRole("button",{name:"Clear canvas",exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll("#layer-list li").length===0);
  assert.equal((await exported()).layers.length,0);

  await page.goto(base+"/atlas/?fragment=painting_141_sem_001");
  await page.getByRole("link",{name:"Open in Collage Studio"}).click();
  await page.waitForFunction(()=>document.querySelector("#export-collage").disabled===false);
  assert.equal((await exported()).layers[0].fragmentId,"painting_141_sem_001");
  await page.setViewportSize({width:390,height:850});
  await page.waitForFunction(()=>document.body.scrollWidth<=window.innerWidth);
  assert.deepEqual(errors,[]);
  console.log("Verified drag, crop, rotation, scaling, opacity, layering, deletion, match selection, audio decoding, JSON export, Atlas entry and mobile width.");
} finally {
  await browser.close();
}
