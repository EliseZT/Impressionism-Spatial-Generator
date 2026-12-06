import assert from "node:assert/strict";
import {readFile,writeFile,mkdir} from "node:fs/promises";
import {resolve,join,extname,sep} from "node:path";
import {chromium} from "./phase06-build/node_modules/playwright-core/index.mjs";
import {presets,resolvePaint,surfaceEvidence} from "./phase08-site/spatial-src/engine/painterly.mjs";

const root=resolve("work/phase08-site/dist"),out=resolve("outputs/inhabiting-perception-painterly-rendering");
await mkdir(out,{recursive:true});
const element={id:"a",kind:"Line",scale:[2,.2,.2],composition:{tier:"primary"},source:{layerId:"a",referenceId:"painting"}};
const colour=new Map([["painting",[[190,50,71],[27,70,124],[210,175,66]]]]);
const fallback=resolvePaint(element,presets.hybrid,null,new Map(),colour);
assert.equal(fallback.fallback,true);
const flat=new Uint8ClampedArray(24*24*4).fill(189);
assert.equal(surfaceEvidence({paint:flat}).reliable,false);
const prime=resolvePaint(element,{...presets.pure,surface:"smooth"},null,new Map(),colour);
const combined=resolvePaint(element,{...presets.pure,surface:"procedural"},null,new Map(),colour);
assert.deepEqual(prime.base,combined.base);
assert.deepEqual(resolvePaint(element,presets.hybrid,{base:"#bf4b35"},new Map(),colour).base,[191,75,53]);

const types={".html":"text/html",".css":"text/css",".js":"text/javascript",".mjs":"text/javascript",".json":"application/json",
  ".ogg":"audio/ogg",".webp":"image/webp",".jpg":"image/jpeg",".png":"image/png"};
const origin="https://painterly-studio.local";
const browser=await chromium.launch({headless:true,args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
try{
  const page=await browser.newPage({viewport:{width:1450,height:1120},acceptDownloads:true});
  const errors=[];page.on("pageerror",error=>errors.push(error.message));
  page.on("console",msg=>{if(msg.type()==="error")errors.push(msg.text());});
  await page.route(origin+"/**",async route=>{
    const pathname=new URL(route.request().url()).pathname;
    const path=resolve(root,"."+pathname+(pathname.endsWith("/")?"index.html":""));
    if(!path.startsWith(root+sep)){await route.abort();return;}
    try{await route.fulfill({status:200,contentType:types[extname(path)]??"application/octet-stream",body:await readFile(path)});}
    catch{await route.fulfill({status:404,body:"Missing"});}
  });
  await page.goto(origin+"/studio/");
  await page.locator("#generate-spatial").click();
  const viewport=page.locator("#spatial-viewport canvas");
  await viewport.waitFor();
  async function pull(name){
    const pending=page.waitForEvent("download");
    await page.locator("#spatial-export").click();
    const file=await pending;
    if(name)await file.saveAs(join(out,name));
    return JSON.parse(await readFile(await file.path(),"utf8"));
  }
  const baseline=await pull();
  assert.equal(baseline.geometry.elements.length>10,true);
  assert.ok(baseline.artistic.elements.some(row=>row.evidence?.reliable));
  const display=page.locator("#spatial-display");
  await display.selectOption("artistic");
  await viewport.hover();
  await page.mouse.wheel(0,-420);
  const preset=page.locator("#spatial-art-preset");
  const waitFrame=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  const shots=[];
  for(const [value,filename] of [["pure","pure-composition.png"],["hybrid","hybrid-painting.png"],["impressionism","immersive-impressionism.png"]]){
    await preset.selectOption(value);
    const state=await pull();
    assert.deepEqual(state.geometry,baseline.geometry);
    assert.equal(state.artistic.preset,value);
    await waitFrame();
    shots.push(await viewport.evaluate(canvas=>canvas.toDataURL()));
    await viewport.screenshot({path:join(out,filename)});
  }
  assert.equal(new Set(shots).size,3);
  await page.locator("#spatial-colours").selectOption("constructivist");
  await page.locator("#spatial-surface").selectOption("source");
  const constructivist=await pull();
  assert.equal(constructivist.artistic.treatment.colour,"constructivist");
  assert.equal(constructivist.artistic.treatment.surface,"source");
  assert.ok(constructivist.artistic.elements.some(row=>row.surface==="source"&&row.referenceId&&row.fragmentId));
  await display.selectOption("hierarchy");
  await waitFrame();
  const hierarchy=await viewport.evaluate(canvas=>canvas.toDataURL());
  await display.selectOption("artistic");
  await waitFrame();
  assert.notEqual(await viewport.evaluate(canvas=>canvas.toDataURL()),hierarchy);
  assert.deepEqual((await pull()).artistic.treatment,constructivist.artistic.treatment);
  const object=baseline.geometry.elements.find(item=>item.composition?.tier==="primary");
  await page.locator("#spatial-object").selectOption(object.id);
  await page.locator("#spatial-material-override summary").click();
  await page.locator("#spatial-manual-colour").check();
  await page.locator("#spatial-override-colour").fill("#b85032");
  await page.getByRole("slider",{name:"Element impasto",exact:true}).fill(".55");
  await page.locator("#spatial-material-lock").check();
  const locked=await pull();
  await preset.selectOption("pure");
  const changed=await pull("artistic-materials-example.json");
  assert.deepEqual(changed.artistic.elements.find(row=>row.id===object.id),locked.artistic.elements.find(row=>row.id===object.id));
  assert.equal(changed.artistic.overrides[object.id].impasto,.55);
  assert.equal(changed.artistic.overrides[object.id].base,"#b85032");
  assert.equal(changed.geometry.elements.find(row=>row.id===object.id).locked,false);
  await page.locator("#spatial-material-reset").click();
  assert.equal((await pull()).artistic.overrides[object.id],undefined);
  await page.locator("#spatial-file").setInputFiles(join(out,"artistic-materials-example.json"));
  await page.waitForFunction(()=>document.querySelector("#spatial-status").textContent.includes("configuration restored"));
  const restored=await pull();
  assert.deepEqual(restored.artistic,changed.artistic);
  assert.deepEqual(restored.geometry,baseline.geometry);
  await preset.selectOption("hybrid");
  await display.selectOption("clay");
  await page.locator("#spatial-walk").click();
  assert.equal(await display.inputValue(),"artistic");
  assert.equal(await page.locator("#spatial-art-guides").isChecked(),false);
  const position=await page.locator("#spatial-position").textContent();
  await page.keyboard.down("KeyW");
  await page.waitForFunction(p=>document.querySelector("#spatial-position").textContent!==p,position);
  await page.waitForFunction(()=>Number(document.querySelector("#spatial-position").textContent.match(/Z (-?[\d.]+)/)[1])<4.7);
  await page.keyboard.up("KeyW");
  await viewport.screenshot({path:join(out,"artistic-first-person.png")});
  await page.keyboard.press("Escape");
  assert.equal(await display.inputValue(),"clay");
  await page.locator("#sound-toggle").click();
  await page.waitForFunction(()=>document.querySelector("#sound-status").textContent.includes("active sound"));
  await page.locator("#sound-toggle").click();
  await page.setViewportSize({width:390,height:850});
  await page.waitForFunction(()=>document.querySelector("#spatial-viewport canvas").width<450);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
  assert.deepEqual(errors,[]);
  await writeFile(join(out,"verification.json"),JSON.stringify({geometryElements:baseline.geometry.elements.length,
    sourceBrushwork:baseline.artistic.elements.filter(row=>row.surface==="source").length,
    fallbacks:baseline.artistic.elements.filter(row=>row.fallback).length,
    verified:["Geometry equality across presets and restored scene","Independent colour and surface",
      "Appropriate fallback for weak paint evidence","Material lock and geometry lock independent",
      "Artistic first person and analytical state restored","Spatial audio and compact layout"]},null,2)+"\n");
  console.log("Artistic presets, geometry equality, colour/surface separation, overrides and restore, navigation, spatial audio and mobile passed.");
}finally{await browser.close();}
