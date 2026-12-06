import assert from "node:assert/strict";
import {readFile,mkdir} from "node:fs/promises";
import {createServer} from "node:http";
import {resolve,join,extname,sep} from "node:path";
import {execFileSync} from "node:child_process";
import {chromium} from "./phase06-build/node_modules/playwright-core/index.mjs";
import data from "./phase08-site/spatial-src/engine/hybrid-data.mjs";
import {analyzeCollage} from "./phase08-site/spatial-src/engine/composition-analysis.mjs";
import {translateComposition} from "./phase08-site/spatial-src/engine/constructivist.mjs";
import {generateHybrid,initial} from "./phase08-site/spatial-src/engine/hybrid-engine.mjs";
import {projections} from "./phase08-site/spatial-src/engine/depth-mapping.mjs";
import {checkPassage,navigationBounds,passageFor} from "./phase08-site/spatial-src/navigation.mjs";

const root=resolve("work/phase08-site"),dist=join(root,"dist");
const out=resolve("outputs/inhabiting-perception-composition-translation");
await mkdir(out,{recursive:true});
const untouched=[
  "dist/assets/studio.js","dist/assets/studio.css","dist/assets/studio-crop.js",
  "dist/assets/studio-spatial.css","spatial-src/engine/collage-materials.mjs","spatial-src/engine/hybrid-renderer.mjs",
  "spatial-src/navigation.mjs","spatial-src/soundscape-model.mjs","spatial-src/soundscape-mixer.mjs","spatial-src/soundscape-ui.mjs",
];
for(const path of untouched)assert.equal(execFileSync("git",["diff","7fd73da","--",path],{cwd:root,encoding:"utf8"}),"",path);

const analysis=analyzeCollage(data.defaultCollage,data),pass=passageFor(16,2.4);
const c=translateComposition(analysis,data);
assert.deepEqual(c,translateComposition(analysis,data));
assert.equal(c.nodes.length,4);
assert.ok(c.evaluation.neighbourhoodRetention>.85);
assert.ok(c.evaluation.proportionRetention>.92);
assert.ok(c.evaluation.dominantRemainsLargest);
assert.ok(c.voidRegion);
assert.equal(c.hierarchy.dominant.length,1);
assert.notDeepEqual(c.nodes,translateComposition(analysis,data,{variant:"prototype"}).nodes);
assert.notDeepEqual(c.nodes,translateComposition(analysis,data,{referenceId:c.prototypes[1].id}).nodes);
for(const projection of projections){
  const settings=initial();
  settings.projection=projection;settings.focus=c.curation.referenceId;
  const model=generateHybrid(analysis,data,settings,{composition:c,extraVoids:[pass.zone]});
  assert.ok(model.elements.every(el=>el.composition));
  assert.ok(model.elements.some(el=>el.composition.relationId));
  assert.ok(model.elements.filter(el=>el.composition.primitive==="primary").length>=3);
  assert.ok(checkPassage(pass,navigationBounds(model,pass)),projection);
  for(const element of model.elements.filter(el=>el.composition.primitive==="primary")){
    const node=c.nodes.find(n=>n.id===element.composition.nodeId);
    const clearance=model.adjustments.some(action=>action.id===element.id);
    assert.ok(clearance||Math.hypot(element.position[0]-node.center[0]*16,element.position[2]-node.center[1]*16)<.28);
  }
}
const overlapping=structuredClone(data.defaultCollage);
const pair=overlapping.layers.slice(0,2);
overlapping.layers=pair;
Object.assign(pair[0].transform,{centerX:465,centerY:320,angleDegrees:22,opacity:1});
Object.assign(pair[1].transform,{centerX:510,centerY:350,angleDegrees:47,opacity:.82});
const crossed=translateComposition(analyzeCollage(overlapping,data),data);
assert.equal(crossed.evaluation.intentionalIntersections,1);
assert.equal(crossed.evaluation.retainedIntersections,1);
assert.equal(crossed.evaluation.newIntersections,0);
pair[1].transform.opacity=0;
const hidden=translateComposition(analyzeCollage(overlapping,data),data);
assert.equal(hidden.features.elements.length,2);
assert.equal(hidden.nodes.length,1);
assert.equal(hidden.evaluation.neighbourhoodRetention,null);

const mime={".html":"text/html",".css":"text/css",".js":"text/javascript",".mjs":"text/javascript",
  ".json":"application/json",".webp":"image/webp",".png":"image/png",".jpg":"image/jpeg",".ogg":"audio/ogg"};
const server=createServer(async(req,res)=>{
  const url=new URL(req.url,"http://localhost"),path=resolve(dist,"."+url.pathname+(url.pathname.endsWith("/")?"index.html":""));
  if(!path.startsWith(dist+sep)){res.writeHead(403).end();return;}
  try{res.writeHead(200,{"Content-Type":mime[extname(path)]??"application/octet-stream"}).end(await readFile(path));}
  catch{res.destroy();}
});
await new Promise((done,fail)=>{server.on("error",fail);server.listen(0,"127.0.0.1",done);});
const browser=await chromium.launch({headless:true,args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
try{
  const page=await browser.newPage({viewport:{width:1440,height:1120},acceptDownloads:true});
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("console",e=>{if(e.type()==="error")errors.push(e.text());});
  await page.goto("http://127.0.0.1:"+server.address().port+"/studio/");
  const generate=page.locator("#generate-spatial"),wait=()=>page.waitForFunction(()=>
    document.querySelector("#composition-reference-image").naturalWidth>0&&document.querySelector("#spatial-object").options.length>3);
  await generate.click();
  await wait();
  const download=async(id,name)=>{
    const pending=page.waitForEvent("download");
    await page.locator(id).click();
    const file=await pending;
    if(name)await file.saveAs(join(out,name));
    return JSON.parse(await readFile(await file.path(),"utf8"));
  };
  const original=await download("#export-collage");
  const baseline=await download("#spatial-export","balanced-composition.json");
  assert.deepEqual(baseline.collage.layers,original.layers);
  assert.equal(baseline.composition.features.elements.length,4);
  assert.ok(baseline.composition.features.elements.every(n=>n.paletteRGB?.length===3));
  assert.deepEqual(baseline.geometry.compositionSource,baseline.composition.curation);
  assert.equal(baseline.navigation.verifiedGroundRoute,true);
  assert.equal(baseline.soundscape.emitters.filter(n=>n.kind==="local").length,4);
  assert.equal(await page.locator("#sound-toggle").textContent(),"Enable sound");
  await page.locator(".composition-review").screenshot({path:join(out,"composition-review.png")});
  await page.locator("#spatial-viewport canvas").screenshot({path:join(out,"inherited-spatial-geometry.png")});
  await page.locator('[data-composition-variant="prototype"]').click();
  const option=await page.locator("#composition-prototype option").evaluateAll(nodes=>nodes.map(n=>n.value)
    .find(id=>id&&id!=="abstract_002"));
  await page.locator("#composition-prototype").selectOption(option);
  const pending=await download("#spatial-export");
  assert.deepEqual(pending.geometry,baseline.geometry);
  assert.deepEqual(pending.composition.curation,baseline.composition.curation);
  await page.locator("#composition-apply").click();
  const outcome=await download("#spatial-export","curated-composition.json");
  assert.equal(outcome.composition.curation.referenceId,option);
  assert.equal(outcome.composition.curation.variant,"prototype");
  assert.notDeepEqual(outcome.geometry.elements,baseline.geometry.elements);
  assert.equal(outcome.settings.focus,option);
  assert.ok(outcome.geometry.elements.every(node=>node.source.referenceId===option));
  await page.locator("#layer-rotation").fill("63");
  await page.locator("#layer-rotation").press("Tab");
  await page.locator("#open-crop").click();
  const crop=page.locator("#crop-w");
  await crop.fill(String(Math.floor(Number(await crop.inputValue())*.8)));
  await page.locator("#apply-crop").click();
  await generate.click();
  const revised=await download("#spatial-export");
  assert.equal(revised.composition.curation.variant,"prototype");
  assert.equal(revised.composition.curation.referenceId,option);
  assert.ok(revised.composition.features.elements.some(n=>n.rotation===63&&n.paletteRGB.length===3));

  await page.locator("#spatial-walk").click();
  assert.equal(await page.locator("#spatial-walk").getAttribute("aria-pressed"),"true");
  await page.keyboard.press("Escape");
  await page.locator("#sound-toggle").click();
  await page.waitForFunction(()=>document.querySelector("#sound-status").textContent.includes("active sound"));
  await page.locator("#sound-toggle").click();
  await page.setViewportSize({width:390,height:850});
  await page.waitForFunction(()=>document.querySelector("#spatial-viewport canvas").width<450);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
  assert.deepEqual(errors,[]);
  console.log("Source export unchanged; structure, crossing retention, all five projections, curated preview and apply, recolour provenance, regeneration, first person, audio and 390 px layout verified.");
}finally{await browser.close();server.close();}
