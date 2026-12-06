import assert from "node:assert/strict";
import {resolve,join} from "node:path";
import {pathToFileURL} from "node:url";
import {readFile} from "node:fs/promises";
import {chromium} from "./phase06-build/node_modules/playwright-core/index.mjs";
import {generate,generators,numeric,sanitize,defaultState} from "../outputs/inhabiting-perception-phase-06/grammar.mjs";
import studies from "../outputs/inhabiting-perception-phase-06/studies.mjs";

for (const [key] of generators) {
  for (const edge of [0,1,3]) {
    for (const study of [undefined,...studies]) {
      const params = Object.fromEntries(Object.entries(numeric).map(([key,band])=>[key,band[edge]]));
      const state = sanitize({generator:key,params},studies);
      const model = generate(state,study);
      assert.ok(model.items.length>0&&model.items.length<220);
      assert.deepEqual(model,generate(state,study));
      for (const entry of model.items) {
        if (entry.kind==="strip") assert.ok(entry.points.every(p=>p.every(Number.isFinite)));
        else assert.ok([entry.x,entry.y,entry.z,entry.h].every(Number.isFinite));
      }
    }
  }
}
const smaller = generate(sanitize({...defaultState,params:{openness:0}},studies));
const larger = generate(sanitize({...defaultState,params:{openness:1}},studies));
assert.ok(larger.passageWidth>smaller.passageWidth);
assert.equal(generate(sanitize({...defaultState,rules:{passage:false}},studies)).passageWidth,0);
assert.notDeepEqual(generate(sanitize({...defaultState,params:{seed:90}},studies)).items,
  generate(sanitize({...defaultState,params:{seed:91}},studies)).items);

const target = resolve("outputs/inhabiting-perception-phase-06");
const browser = await chromium.launch({
  headless:true,
  args:["--use-angle=swiftshader"],
});
try {
  const page = await browser.newPage({viewport:{width:1460,height:950},acceptDownloads:true});
  const errors=[];
  page.on("pageerror",error=>errors.push(String(error)));
  page.on("console",message=>{if (message.type()==="error") errors.push(message.text());});
  await page.goto(pathToFileURL(join(target,"Spatial Grammar Lab.html")).href);
  await page.waitForFunction(()=>document.querySelector("#elements")?.textContent !== "–");
  assert.equal(await page.locator("#webgl-error").isVisible(),false,errors.join("\n"));
  assert.equal(await page.locator("#viewport canvas").count(),1);
  await page.screenshot({path:join(target,"lab-preview.png")});
  for (const [key,label] of generators) {
    await page.getByRole("button",{name:label,exact:true}).click();
    await page.waitForFunction(label=>document.querySelector("h1").textContent===label,label);
    assert.ok(Number(await page.locator("#elements").textContent())>=2);
    await page.locator("#viewport").screenshot({path:resolve("work/phase06-"+key+".png")});
  }
  const previous = await page.locator("#passage").textContent();
  await page.locator("#slider-openness").focus();
  await page.keyboard.press("End");
  await page.waitForFunction(value=>document.querySelector("#passage").textContent!==value,previous);
  await page.getByLabel("Clear passage",{exact:true}).uncheck();
  await page.waitForFunction(()=>document.querySelector("#passage").textContent==="Off");
  await page.getByRole("button",{name:"Plan",exact:true}).click();
  assert.equal(await page.getByRole("button",{name:"Plan",exact:true}).getAttribute("aria-pressed"),"true");
  const settingsPromise=page.waitForEvent("download");
  await page.getByRole("button",{name:"Export settings"}).click();
  const settings=await settingsPromise;
  const saved=JSON.parse(await readFile(await settings.path(),"utf8"));
  assert.equal(saved.params.openness,1);
  assert.equal(saved.rules.passage,false);
  assert.equal(saved.view,"plan");
  await page.getByRole("button",{name:"Reset",exact:true}).click();
  await page.locator("#load").setInputFiles(await settings.path());
  await page.waitForFunction(()=>document.querySelector("#status").textContent==="Settings imported.");
  assert.equal(await page.getByLabel("Clear passage",{exact:true}).isChecked(),false);
  const pngPromise=page.waitForEvent("download");
  await page.getByRole("button",{name:"Export PNG"}).click();
  const png=await pngPromise;
  assert.ok((await readFile(await png.path())).length>8000);
  await page.setViewportSize({width:390,height:850});
  assert.equal(await page.evaluate(()=>document.body.scrollWidth<=window.innerWidth),true);
  assert.deepEqual(errors,[]);
  console.log("All seven models rendered. Verified slider and rule updates, settings round-trip, PNG export, mobile width and zero browser errors.");
} finally {
  await browser.close();
}
