import assert from "node:assert/strict";
import {readFile,writeFile} from "node:fs/promises";
import {resolve,join} from "node:path";
import {pathToFileURL} from "node:url";
import {chromium} from "./phase06-build/node_modules/playwright-core/index.mjs";
import {defaults,translate,validateCollage} from "../outputs/inhabiting-perception-phase-06/translation.mjs";
import starter from "../outputs/inhabiting-perception-phase-06/translation-starter.mjs";

const home=resolve("outputs/inhabiting-perception-phase-06");
const source=validateCollage(starter.collage);
const before=translate(source,defaults);
const tall=translate(source,{...defaults,levelSpacing:3});
const plan=geometry=>geometry.decks.map(({x,z,width,depth,angle})=>({x,z,width,depth,angle}));
assert.deepEqual(plan(before),plan(tall));
assert.notDeepEqual(before.decks.map(deck=>deck.top),tall.decks.map(deck=>deck.top));
assert.ok(before.stacks.some(row=>row.relationship==="vertical overlap"));
assert.ok(before.stairs.length>0);
assert.equal(translate(source,{...defaults,supports:false,transitions:false}).stairs.length,0);
assert.equal(translate(source,{...defaults,supports:false,transitions:false}).supports.length,0);
assert.throws(()=>validateCollage({schema:starter.collage.schema,layers:[]}));

const browser=await chromium.launch({headless:true,args:["--use-angle=swiftshader"]});
try{
  const page=await browser.newPage({viewport:{width:1500,height:1120},acceptDownloads:true});
  const errors=[];
  page.on("pageerror",error=>errors.push(String(error)));
  page.on("console",msg=>{if(msg.type()==="error") errors.push(msg.text());});
  await page.goto(pathToFileURL(join(home,"Spatial Grammar Lab.html")).href);
  await page.getByRole("link",{name:"2D-to-3D Translation"}).click();
  await page.waitForFunction(()=>document.querySelectorAll("#decks tr").length===4);
  assert.equal(await page.locator("#viewport canvas").count(),1);
  assert.match(await page.locator("#summary").textContent(),/4 decks · 4 levels · 2 stepped links/);
  await page.screenshot({path:join(home,"translation-preview.png")});
  await page.getByRole("button",{name:"Elevation",exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll(".datum-mark").length>=4);
  await page.screenshot({path:join(home,"translation-elevation.png")});

  async function download(){
    const saved=page.waitForEvent("download");
    await page.getByRole("button",{name:"Export translation",exact:true}).click();
    const downloaded=await saved;
    return JSON.parse(await readFile(await downloaded.path(),"utf8"));
  }
  const first=await download();
  await writeFile(join(home,"spatial-translation-example.json"),JSON.stringify(first,null,2)+"\n");
  assert.equal(first.geometry.stacks.length,1);
  assert.equal(first.activeView,"section");
  const spacing=page.getByLabel("Vertical spacing",{exact:true});
  await spacing.focus();
  await spacing.press("End");
  const higher=await download();
  assert.deepEqual(plan(higher.geometry),plan(first.geometry));
  assert.ok(higher.geometry.decks[3].top>first.geometry.decks[3].top);
  await page.getByLabel("Elevation level",{exact:true}).selectOption("1");
  const manual=await download();
  assert.equal(manual.geometry.decks.find(deck=>deck.id===manual.selectedLayerId).level,1);
  await page.getByLabel("Ground supports",{exact:true}).uncheck();
  await page.getByLabel("Stepped links",{exact:true}).uncheck();
  const inactive=await download();
  assert.equal(inactive.geometry.supports.length,0);
  assert.equal(inactive.geometry.stairs.length,0);
  await page.locator("#upload").setInputFiles(resolve("outputs/inhabiting-perception-phase-09/starter-collage.json"));
  await page.waitForFunction(()=>document.querySelector("#status")?.textContent.startsWith("Imported "));
  assert.equal((await download()).source.layers.length,4);
  await page.setViewportSize({width:390,height:850});
  await page.waitForFunction(()=>document.body.scrollWidth<=innerWidth);
  assert.deepEqual(errors,[]);
  console.log("Verified independent elevation, stacked overlaps, stepped links, per-deck overrides, view changes, Studio import and JSON export.");
}finally{await browser.close();}
