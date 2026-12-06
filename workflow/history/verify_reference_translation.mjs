import assert from "node:assert/strict";
import {readFile,mkdir,writeFile} from "node:fs/promises";
import {execFileSync} from "node:child_process";
import {createServer} from "node:http";
import {resolve,join,extname,sep} from "node:path";
import {chromium} from "./phase06-build/node_modules/playwright-core/index.mjs";
import evidence from "./phase08-site/spatial-src/engine/hybrid-data.mjs";
import {analyzeCollage} from "./phase08-site/spatial-src/engine/composition-analysis.mjs";
import {integrateComposition} from "./phase08-site/spatial-src/engine/integrated-composition.mjs";
import {generateHybrid,initial} from "./phase08-site/spatial-src/engine/hybrid-engine.mjs";
import {passageFor,navigationBounds,checkPassage} from "./phase08-site/spatial-src/navigation.mjs";

const cwd=resolve("work/phase08-site"),dist=join(cwd,"dist"),out=resolve("outputs/inhabiting-perception-reference-translation");
await mkdir(out,{recursive:true});
for(const path of ["dist/assets/studio.css","dist/assets/studio-crop.js","dist/data","spatial-src/navigation.mjs",
  "spatial-src/soundscape-mixer.mjs","spatial-src/soundscape-model.mjs","spatial-src/soundscape-ui.mjs","spatial-src/engine/collage-materials.mjs"]){
  assert.equal(execFileSync("git",["diff","1e1335e","--",path],{cwd,encoding:"utf8"}),"",path);
}
const base=structuredClone(evidence.defaultCollage);base.layers=base.layers.slice(0,3);
const passage=passageFor(16,2.4);
function build(source,options={},mask=new Map(),palette=new Map()){
  const a=analyzeCollage(source,evidence),c=integrateComposition(a,evidence,options,palette,mask);
  return {composition:c,geometry:generateHybrid(a,evidence,initial(),{composition:c,extraVoids:[passage.zone]})};
}
function variant(change){
  const collage=structuredClone(base);change(collage.layers);return collage;
}
const baseline=build(base,{primary:"P02",layerMode:"depth"});
const anchors=x=>x.geometry.spatialSkeleton.regions;
const element=(x,id)=>x.geometry.elements.find(e=>e.id==="module/"+id);
const chosenIds=source=>new Map(source.layers.map(l=>[l.instanceId,l.compositionReference?.id]));
const labelled=[];
for(const id of ["P01","P02","P04","P06","P08"]){
  const scene=build(base,{primary:id});
  assert.equal(scene.geometry.spatialSkeleton.topology,id);
  assert.ok(scene.geometry.validation.connections>5);
  assert.equal(scene.geometry.validation.detached,0);
  assert.ok(checkPassage(passage,navigationBounds(scene.geometry,passage)));
  for(const layer of base.layers){
    assert.equal(scene.composition.modules.find(m=>m.layerId===layer.instanceId).referenceId,chosenIds(base).get(layer.instanceId));
    assert.ok(scene.geometry.elements.some(e=>e.source.sourceLayerIds.includes(layer.instanceId)));
  }
  assert.equal(scene.composition.hierarchy.dominant,baseline.composition.hierarchy.dominant);
  labelled.push({prototype:id,members:scene.geometry.elements.length,connections:scene.geometry.validation.connections});
}
const id=base.layers[0].instanceId;
const size=build(variant(l=>{l[0].transform.scaleX*=1.55;l[0].transform.scaleY*=1.55;}),{primary:"P02",layerMode:"depth"});
assert.ok(size.composition.relationshipGraph.nodes.find(n=>n.id===id).originalArea>baseline.composition.relationshipGraph.nodes.find(n=>n.id===id).originalArea*2);
assert.notDeepEqual(element(size,id).scale,element(baseline,id).scale);
const swapped=build(variant(l=>{[l[0].zIndex,l[1].zIndex]=[l[1].zIndex,l[0].zIndex];}),{primary:"P02",layerMode:"depth"});
assert.notDeepEqual(anchors(baseline).find(n=>n.sourceId===id).centre,anchors(swapped).find(n=>n.sourceId===id).centre);
const overlap=build(variant(l=>{l[1].transform.centerX=l[0].transform.centerX+12;l[1].transform.centerY=l[0].transform.centerY-10;}),{primary:"P02",layerMode:"depth"});
assert.ok(overlap.composition.links.some(edge=>edge.originalType==="overlap"||edge.originalType==="containment"));
assert.ok(overlap.geometry.relationships.some(edge=>edge.realized&&(edge.type==="superposition"||edge.type==="nesting")));
const moved=build(variant(l=>{l[0].transform.centerX-=93;l[0].transform.centerY+=77;}),{primary:"P02",layerMode:"depth"});
assert.notDeepEqual(moved.composition.axes.origin,baseline.composition.axes.origin);
assert.notDeepEqual(anchors(moved),anchors(baseline));
const rotated=build(variant(l=>{l[0].transform.angleDegrees+=45;}),{primary:"P02",layerMode:"depth"});
assert.notEqual(rotated.composition.nodes.find(n=>n.id===id).angle,baseline.composition.nodes.find(n=>n.id===id).angle);
const single=build(variant(l=>{l.splice(1);}),{primary:"P04"});
assert.equal(single.composition.modules.length,1);assert.ok(single.geometry.elements.length>0);
const shared=build(variant(l=>{l.forEach(row=>{row.transform.angleDegrees=25;});}),{primary:"P06"});
assert.equal(shared.composition.modules.length,3);
assert.ok(shared.geometry.spatialSkeleton.nodes.some(n=>n.id.includes("bay")));
const separated=build(variant(l=>{l.forEach((item,i)=>{item.transform.centerX=140+i*335;item.transform.scaleX*=.52;item.transform.scaleY*=.52;});}),{primary:"P08"});
assert.ok(separated.geometry.voids.some(zone=>zone.id==="courtyard"));
assert.ok(separated.composition.relationshipGraph.edges.some(edge=>edge.type==="separation"));
const complex=structuredClone(base);complex.layers=Array.from({length:16},(_,i)=>{
  const row=structuredClone(base.layers[i%3]);row.instanceId="demo-"+i;row.zIndex=i;
  Object.assign(row.transform,{centerX:130+(i%4)*225,centerY:100+Math.floor(i/4)*155,scaleX:.28,scaleY:.28});
  return row;
});
const dense=build(complex,{primary:"P06"});
assert.equal(dense.composition.modules.length,16);
assert.ok(dense.geometry.elements.length<180);
assert.deepEqual(build(base,{primary:"P02",layerMode:"depth"}),baseline);
const mask=new Map([[id,{side:2,alpha:Uint8Array.from([255,0,0,0])}]]);
const masked=build(base,{primary:"P02"},mask);
assert.ok(masked.composition.relationshipGraph.nodes.find(n=>n.id===id).originalArea<
  baseline.composition.relationshipGraph.nodes.find(n=>n.id===id).originalArea*.35);
const dominantSmall=build(variant(l=>{l[0].transform.scaleX*=.65;l[0].transform.scaleY*=.65;}),{primary:"P02",dominant:id});
assert.equal(dominantSmall.composition.hierarchy.dominant,id);
const salientId=[...baseline.composition.relationshipGraph.nodes].sort((a,b)=>b.saliency-a.saliency)[0].id;
const focalStudy=build(variant(l=>{
  const small=l.find(row=>row.instanceId===salientId);
  small.transform.scaleX*=.51;small.transform.scaleY*=.51;
}),{primary:"P02"});
assert.ok(focalStudy.composition.nodes.find(n=>n.id===salientId).focal);
assert.ok(focalStudy.geometry.elements.some(e=>e.id==="joint/"+salientId));
assert.ok(!focalStudy.composition.nodes.find(n=>n.id===salientId&&n.role==="dominant"));
const sourceForeground=base.layers[2].instanceId;
const largeBack=build(variant(l=>{l[0].transform.scaleX*=1.58;l[0].transform.scaleY*=1.58;}),
  {primary:"P01",layerMode:"height",weights:{size:1,visible:0,layer:0,saliency:0,connectivity:0,contrast:0}});
assert.equal(largeBack.composition.hierarchy.dominant,id);
assert.ok(element(largeBack,id).position[1]<element(largeBack,sourceForeground).position[1]);
await writeFile(join(out,"verified-scenes.json"),JSON.stringify({labelled,baseline,overlap,separated,dense,focalStudy,largeBack},null,2));

const types={".html":"text/html",".js":"text/javascript",".mjs":"text/javascript",".css":"text/css",".json":"application/json",
  ".webp":"image/webp",".png":"image/png",".ogg":"audio/ogg",".jpg":"image/jpeg"};
const server=createServer(async(req,res)=>{
  const path=new URL(req.url,"http://localhost").pathname;
  const file=resolve(dist,"."+path+(path.endsWith("/")?"index.html":""));
  if(!file.startsWith(dist+sep)){res.writeHead(403).end();return;}
  try{const contents=await readFile(file);res.writeHead(200,{"Content-Type":types[extname(file)]??"application/octet-stream"}).end(contents);}
  catch{res.writeHead(404).end();}
});
await new Promise((done,fail)=>{server.on("error",fail);server.listen(0,"127.0.0.1",done);});
const browser=await chromium.launch({headless:true,args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
try{
  const page=await browser.newPage({viewport:{width:1440,height:1140},acceptDownloads:true});
  const browserOrigin=process.env.REFERENCE_TEST_OFFLINE?"https://studio-test.local":"http://127.0.0.1:"+server.address().port;
  if(process.env.REFERENCE_TEST_OFFLINE){
    await page.route(browserOrigin+"/**",async route=>{
      const path=new URL(route.request().url()).pathname;
      const file=resolve(dist,"."+path+(path.endsWith("/")?"index.html":""));
      if(!file.startsWith(dist+sep)){await route.abort();return;}
      try{await route.fulfill({status:200,contentType:types[extname(file)]??"application/octet-stream",body:await readFile(file)});}
      catch{await route.fulfill({status:404,body:"Not found"});}
    });
  }
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("console",m=>{if(m.type()==="error")errors.push(m.text());});
  await page.goto(browserOrigin+"/studio/");
  await page.locator("#generate-spatial").click();
  const viewport=page.locator("#spatial-viewport canvas");
  await viewport.waitFor();
  const pull=async(locator,name)=>{
    const pending=page.waitForEvent("download");
    await page.locator(locator).click();
    const file=await pending;
    if(name)await file.saveAs(join(out,name));
    return JSON.parse(await readFile(await file.path(),"utf8"));
  };
  const original=await pull("#export-collage"),initial=await pull("#spatial-export");
  assert.deepEqual(original.layers,initial.collage.layers);
  assert.equal(initial.review.display,"clay");
  assert.ok(initial.composition.relationshipGraph.nodes.every(n=>n.alphaBasis==="sampled crop mask"));
  assert.equal(initial.composition.modules.length,4);
  assert.ok(initial.composition.modules.every(n=>n.geometry.length&&n.referenceId===chosenIds(original).get(n.layerId)));
  const referenceCards=page.locator(".composition-reference-card");
  assert.equal(await referenceCards.count(),4);
  assert.deepEqual(await referenceCards.evaluateAll(cards=>cards.map(card=>[card.dataset.layerId,card.dataset.referenceId])),
    [...chosenIds(original)]);
  assert.equal(await referenceCards.locator("img").count(),4);
  assert.equal(new Set(await referenceCards.evaluateAll(cards=>cards.map(card=>card.dataset.referenceId))).size,3);
  const firstCard=referenceCards.first(),firstLayer=await firstCard.getAttribute("data-layer-id");
  await firstCard.click();
  assert.equal(await page.locator("#composition-prototype").inputValue(),firstLayer);
  assert.equal(await firstCard.getAttribute("aria-pressed"),"true");
  assert.equal(await referenceCards.count(),4);
  assert.equal(await page.locator("#composition-source text").count(),4);
  assert.equal(await page.locator("#composition-diagram text").count(),4);
  assert.ok(initial.navigation.verifiedGroundRoute);
  assert.equal(await page.locator("#sound-toggle").textContent(),"Enable sound");
  await page.locator(".composition-review").screenshot({path:join(out,"unified-composition.png")});
  await page.locator(".composition-tiles").screenshot({path:join(out,"composition-reference-gallery.png")});
  await page.locator("#spatial-camera").selectOption("Orthographic");
  for(const id of ["P01","P02","P04","P06","P08"]){
    await page.locator("#composition-primary").selectOption(id);
    if(await page.locator("#composition-apply").isEnabled())await page.locator("#composition-apply").click();
    const exported=await pull("#spatial-export",id+"-scene.json");
    assert.equal(exported.geometry.spatialSkeleton.topology,id);
    assert.ok(exported.navigation.verifiedGroundRoute,id);
    await viewport.screenshot({path:join(out,id+".png")});
  }
  await page.locator("#spatial-camera").selectOption("Top");
  await viewport.screenshot({path:join(out,"courtyard-plan.png")});
  await page.locator("#spatial-camera").selectOption("Section");
  assert.ok(await page.locator("#spatial-section-control").isVisible());
  await page.locator("#spatial-display").selectOption("skeleton");
  await viewport.screenshot({path:join(out,"skeleton-section.png")});
  await page.locator("#spatial-display").selectOption("clay");
  const item=await page.locator("#spatial-object option").evaluateAll(nodes=>nodes.find(o=>o.value.startsWith("module/"))?.value);
  await page.locator("#spatial-object").selectOption(item);
  await page.locator("#spatial-lock").click();
  assert.equal(await page.locator("#spatial-lock").textContent(),"Unlock element");
  const first=await pull("#spatial-export","locked-example.json");
  assert.ok(first.review.spatialLocks[item]);
  await page.locator("#spatial-file").setInputFiles(join(out,"locked-example.json"));
  await page.waitForFunction(()=>document.querySelector("#spatial-status").textContent.includes("configuration restored"));
  assert.deepEqual((await pull("#spatial-export")).geometry,first.geometry);
  await page.locator("#spatial-walk").click();
  assert.equal(await page.locator("#spatial-walk").getAttribute("aria-pressed"),"true");
  await page.keyboard.press("Escape");
  await page.locator("#sound-toggle").click();
  await page.waitForFunction(()=>document.querySelector("#sound-status").textContent.includes("active sound"));
  await page.locator("#sound-toggle").click();
  await page.setViewportSize({width:390,height:820});
  await page.waitForFunction(()=>document.querySelector("#spatial-viewport canvas").width<450);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
  await page.locator("#layer-list li").first().getByRole("button").first().click();
  const referenceSelect=page.locator("#studio-reference");
  const changedId=await referenceSelect.locator("option").evaluateAll((choices)=>choices.find(choice=>choice.value&&choice.value!==choice.parentElement.value)?.value);
  assert.ok(changedId);
  const beforeRefs=await referenceCards.evaluateAll(cards=>cards.map(card=>[card.dataset.layerId,card.dataset.referenceId]));
  await referenceSelect.selectOption(changedId);
  const afterRefs=await referenceCards.evaluateAll(cards=>cards.map(card=>[card.dataset.layerId,card.dataset.referenceId]));
  assert.equal(afterRefs.filter(([id,ref],i)=>id===beforeRefs[i][0]&&ref!==beforeRefs[i][1]).length,1);
  assert.ok(afterRefs.some(([,ref])=>ref===changedId));
  assert.equal(await referenceCards.count(),4);
  assert.equal(await firstCard.locator("img").count(),1);
  assert.match(await page.locator("#composition-reference-note").textContent(),/current canvas/);
  await page.locator("#generate-spatial").click();
  await page.waitForFunction(value=>[...document.querySelectorAll(".composition-reference-card")].some(card=>card.dataset.referenceId===value),changedId);
  assert.equal(await referenceCards.count(),4);
  await page.locator(".library-item").first().click();
  await page.waitForFunction(()=>document.querySelectorAll(".composition-reference-card").length===5);
  await page.locator("#delete-layer").click();
  await page.waitForFunction(()=>document.querySelectorAll(".composition-reference-card").length===4);
  await page.locator("#clear-canvas").click();
  await page.waitForFunction(()=>document.querySelector("#composition-reference-count").textContent==="0 layers");
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify(labelled));
  console.log("Source matching and alpha visibility, eight sensitivity studies, 16-layer complexity, proportion, overlap, all five live prototypes, save/restore, navigation, audio and mobile passed.");
}finally{await browser.close();server.close();}
