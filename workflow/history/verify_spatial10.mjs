import assert from "node:assert/strict";
import {readFile,mkdir} from "node:fs/promises";
import {createServer} from "node:http";
import {resolve,join,extname,sep} from "node:path";
import {chromium} from "./phase06-build/node_modules/playwright-core/index.mjs";
import {clearAt,moveThrough,navigationBounds,checkPassage,passageFor} from "./phase08-site/spatial-src/navigation.mjs";

const testPassage=passageFor(16,2.4);
const obstacle={elements:[{position:[2,1,0],scale:[1,2,1],rotation:[0,0,0]}],summary:{top:2}};
const testWorld=navigationBounds(obstacle,testPassage);
assert.ok(checkPassage(testPassage,testWorld));
assert.ok(!clearAt([2,1.64,0],testWorld));
assert.ok(moveThrough([0,1.64,0],[4,0,0],testWorld)[0]<1.25,"Walking must stop before an obstruction");
assert.ok(moveThrough([0,1.64,0],[4,0,-3],testWorld)[2]<-2,"Diagonal motion must allow sliding");
assert.ok(!checkPassage(testPassage,navigationBounds({...obstacle,elements:obstacle.elements.map(e=>({...e,position:[0,1,0]}))},testPassage)));

const root=resolve(process.env.SPATIAL_DIST??"work/phase08-site/dist");
const result=resolve("outputs/inhabiting-perception-phase-10");
await mkdir(result,{recursive:true});
const types={".js":"text/javascript",".mjs":"text/javascript",".json":"application/json",".html":"text/html",
  ".css":"text/css",".webp":"image/webp",".png":"image/png",".ogg":"audio/ogg",".mp3":"audio/mpeg",".jpg":"image/jpeg"};
async function asset(url){
  const pathname=new URL(url,"http://localhost").pathname;
  const path=resolve(root,"."+pathname+(pathname.endsWith("/")?"index.html":""));
  if(!path.startsWith(root+sep))return {status:403,body:"Invalid path"};
  try{return {status:200,contentType:types[extname(path)]??"application/octet-stream",body:await readFile(path)};}
  catch{return {status:404,body:"Not found"};}
}
let server;
if(process.env.SPATIAL_TEST_SERVER) {
  server=createServer(async (request,response)=>{
    const item=await asset(request.url);
    response.writeHead(item.status,{"Content-Type":item.contentType??"text/plain"}).end(item.body);
  });
  await new Promise((done,fail)=>{server.on("error",fail);server.listen(0,"127.0.0.1",done);});
}
const base=server?"http://127.0.0.1:"+server.address().port:process.env.SPATIAL_TEST_URL??"https://perception-test.local";
const browser=await chromium.launch({headless:true,args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
try{
  const page=await browser.newPage({viewport:{width:1440,height:1120},acceptDownloads:true});
  if(!process.env.SPATIAL_TEST_URL&&!server){
    await page.route(base+"/**",async route=>route.fulfill(await asset(route.request().url())));
  }
  const errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  page.on("console",message=>{if(message.type()==="error")errors.push(message.text());});
  const generate=page.locator("#generate-spatial"),viewport=page.locator("#spatial-viewport canvas");
  const stage=page.locator("#spatial-studio"),note=page.locator("#spatial-status");
  await page.goto(base+"/studio/");
  await page.waitForFunction(()=>!document.querySelector("#generate-spatial").disabled);
  assert.equal(await page.locator("#layer-list li").count(),4);
  assert.equal(await stage.isVisible(),false);
  await generate.click();
  await page.waitForFunction(()=>document.querySelector("#spatial-status").textContent.startsWith("4 collage layers"));
  await viewport.waitFor();
  assert.ok((await viewport.evaluate(canvas=>canvas.toDataURL().length))>20000);
  assert.match(await page.locator("#spatial-passage").textContent(),/route clear/);
  await stage.screenshot({path:join(result,"spatial-orbit.png"),animations:"disabled"});

  const pull=async(selector,name)=>{
    const download=page.waitForEvent("download");
    await page.locator(selector).click();
    const file=await download;
    if(name)await file.saveAs(join(result,name));
    return JSON.parse(await readFile(await file.path(),"utf8"));
  };
  const original=await pull("#export-collage");
  const space=await pull("#spatial-export","spatial-scene.json");
  assert.ok(space.navigation.verifiedGroundRoute);
  assert.equal(space.materials.length,4);
  assert.deepEqual(space.collage.layers,original.layers);
  assert.equal(space.geometry.coordinateSystem.up,"Y");
  assert.ok(space.geometry.elements.some(element=>element.position[1]>3));

  await page.locator("#spatial-walk").click();
  assert.equal(await page.locator("#spatial-walk").getAttribute("aria-pressed"),"true");
  assert.ok(await viewport.evaluate(node=>node===document.activeElement));
  const pose=()=>page.locator("#spatial-position").textContent();
  const start=await pose();
  const frameBefore=await viewport.evaluate(canvas=>canvas.toDataURL());
  await page.keyboard.down("KeyW");
  await page.waitForFunction(text=>document.querySelector("#spatial-position").textContent!==text,start);
  await page.waitForFunction(z=>Number(document.querySelector("#spatial-position").textContent.match(/Z (-?[\d.]+)/)[1])<z-2,space.navigation.start[2]);
  await page.keyboard.up("KeyW");
  assert.notEqual(await viewport.evaluate(canvas=>canvas.toDataURL()),frameBefore);
  await stage.screenshot({path:join(result,"spatial-first-person.png"),animations:"disabled"});
  const beforeDrag=await viewport.evaluate(canvas=>canvas.toDataURL());
  const rect=await viewport.boundingBox(),cx=rect.x+rect.width/2,cy=rect.y+rect.height/2;
  await page.mouse.move(cx,cy);await page.mouse.down();await page.mouse.move(cx+85,cy-18,{steps:6});await page.mouse.up();
  assert.notEqual(await viewport.evaluate(canvas=>canvas.toDataURL()),beforeDrag);
  await page.locator("#spatial-flight").check();
  await page.keyboard.down("KeyE");
  await page.waitForFunction(()=>Number(document.querySelector("#spatial-position").textContent.match(/Y ([\d.]+)/)[1])>2);
  await page.keyboard.up("KeyE");
  await page.locator("#spatial-flight").uncheck();
  assert.match(await pose(),/Y 1\.64/);
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#spatial-orbit").getAttribute("aria-pressed"),"true");

  await page.getByRole("slider",{name:"Clear passage (m)",exact:true}).fill("3.2");
  await page.locator("#spatial-projection").selectOption("Elevation");
  const changed=await pull("#spatial-export");
  assert.equal(changed.navigation.passageWidth,3.2);
  assert.equal(changed.geometry.projection,"Elevation");
  const element=changed.geometry.elements.find(row=>row.kind==="Point");
  await page.locator("#spatial-object").selectOption(element.id);
  await page.getByRole("spinbutton",{name:"Position (m) Y",exact:true}).fill("11");
  await page.getByRole("spinbutton",{name:"Position (m) Y",exact:true}).press("Tab");
  const edited=await pull("#spatial-export");
  assert.equal(edited.geometry.elements.find(row=>row.id===element.id).position[1],11);

  await page.locator("#layer-rotation").fill("95");
  await page.locator("#layer-rotation").press("Tab");
  await page.locator("#layer-opacity").fill("40");
  await page.locator("#open-crop").click();
  const cropWidth=page.locator("#crop-w");
  await cropWidth.fill(String(Math.floor(Number(await cropWidth.inputValue())*.75)));
  await page.locator("#apply-crop").click();
  assert.match(await note.textContent(),/Collage edited/);
  await generate.click();
  await page.waitForFunction(()=>document.querySelector("#spatial-status").textContent.startsWith("4 collage layers"));
  const rebuilt=await pull("#spatial-export");
  const updatedLayer=rebuilt.collage.layers.find(layer=>layer.transform.angleDegrees===95);
  assert.equal(updatedLayer.transform.opacity,.4);
  const previousLayer=space.collage.layers.find(layer=>layer.instanceId===updatedLayer.instanceId);
  assert.ok(updatedLayer.crop.width<previousLayer.crop.width);
  assert.ok(rebuilt.geometry.elements.some(row=>row.source.layerId===updatedLayer.instanceId&&row.source.referenceId));
  assert.equal(rebuilt.geometry.elements.find(row=>row.id===element.id).position[1],11);
  await page.setViewportSize({width:390,height:830});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
  await page.locator("#clear-canvas").click();
  await page.waitForFunction(()=>document.querySelector("#generate-spatial").disabled);
  assert.deepEqual(errors,[]);
  console.log("Studio connection, real Four-layer generation, passage/collision, first-person input, flight, live parameters, crop/rotation/opacity round trip, export and mobile sizing passed.");
}finally{await browser.close();server?.close();}
