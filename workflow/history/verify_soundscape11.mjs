import assert from "node:assert/strict";
import {readFile,mkdir} from "node:fs/promises";
import {createServer} from "node:http";
import {resolve,join,extname,sep} from "node:path";
import {chromium} from "./phase06-build/node_modules/playwright-core/index.mjs";
import {attenuation,selectedSound,sourceCatalog,soundscape} from "./phase08-site/spatial-src/soundscape-model.mjs";

const root=resolve("work/phase08-site/dist"),out=resolve("outputs/inhabiting-perception-phase-11");
const json=async path=>JSON.parse(await readFile(path,"utf8"));
await mkdir(out,{recursive:true});
const archive=await json(join(root,"data/audio.json"));
const data=sourceCatalog(archive);
assert.equal(data.size,84);
const original=await json(resolve("outputs/inhabiting-perception-phase-10/spatial-scene.json"));
const emitters=soundscape(original.collage,original.geometry,data,16);
assert.equal(emitters.length,7);
const local=emitters.filter(row=>row.kind==="local");
assert.equal(local.length,4);
assert.ok(local.every(row=>row.defaultSound?.origin==="Collage recommendation"));
assert.ok(local.every(row=>original.geometry.elements.some(el=>el.id===row.elementId)));
for(const row of emitters){
  if(row.kind==="global"){assert.equal(attenuation(row,[70,15,30]).gain,1);continue;}
  const [x,y,z]=row.position;
  assert.equal(attenuation(row,row.position).gain,1);
  assert.equal(attenuation(row,[x,y,z+row.radius+1]).gain,0);
  const middle=attenuation(row,[x+row.radius*.62,y,z]).gain;
  assert.ok(middle>0&&middle<1);
  assert.equal(attenuation(row,[x,y+row.radius+1,z]).gain,row.kind==="regional"?1:0);
}
assert.equal(selectedSound(local[0],new Map([[local[0].id,"mute"]]),data),null);
assert.equal(selectedSound(local[0],new Map([[local[0].id,"nature_112"]]),data).id,"nature_112");
for(const emitter of emitters)await readFile(join(root,emitter.defaultSound.asset));

const mime={".html":"text/html",".js":"text/javascript",".mjs":"text/javascript",".json":"application/json",
  ".css":"text/css",".webp":"image/webp",".png":"image/png",".ogg":"audio/ogg",".mp3":"audio/mpeg",".jpg":"image/jpeg"};
const server=createServer(async (request,response)=>{
  const url=new URL(request.url,"http://localhost"),path=resolve(root,"."+url.pathname+(url.pathname.endsWith("/")?"index.html":""));
  if(!path.startsWith(root+sep)){response.writeHead(403).end();return;}
  try{
    const content=await readFile(path);
    response.writeHead(200,{"Content-Type":mime[extname(path)]??"application/octet-stream","Content-Length":content.length});
    response.end(content);
  }catch{response.writeHead(404).end();}
});
await new Promise((done,fail)=>{server.on("error",fail);server.listen(0,"127.0.0.1",done);});
const browser=await chromium.launch({headless:true,args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
try{
  const page=await browser.newPage({viewport:{width:1500,height:1100},acceptDownloads:true});
  const media=[],bad=[];
  page.on("pageerror",e=>bad.push(e.message));
  page.on("console",e=>{if(e.type()==="error")bad.push(e.text());});
  page.on("request",req=>{if(new URL(req.url()).pathname.endsWith(".ogg"))media.push(new URL(req.url()).pathname);});
  await page.addInitScript(()=>{
    const Original=window.AudioContext;
    window.audioProbe={contexts:[],starts:[],panners:[],analysers:[]};
    window.AudioContext=class extends Original {
      constructor(...args){super(...args);window.audioProbe.contexts.push(this);}
      createBufferSource(){
        const node=super.createBufferSource(),start=node.start.bind(node);
        node.start=(...args)=>{window.audioProbe.starts.push({duration:node.buffer.duration,loop:node.loop});start(...args);};
        return node;
      }
      createPanner(){const node=super.createPanner();window.audioProbe.panners.push(node);return node;}
      createDynamicsCompressor(){
        const node=super.createDynamicsCompressor(),meter=this.createAnalyser();
        node.connect(meter);window.audioProbe.analysers.push(meter);return node;
      }
    };
  });
  await page.goto("http://127.0.0.1:"+server.address().port+"/studio/");
  await page.locator("#generate-spatial").click();
  await page.waitForFunction(()=>document.querySelector("#sound-source").options.length===7);
  const toggle=page.locator("#sound-toggle");
  assert.equal(await toggle.textContent(),"Enable sound");
  assert.equal(await page.evaluate(()=>window.audioProbe.contexts.length),0);
  assert.deepEqual(media,[]);
  await toggle.click();
  await page.waitForFunction(()=>window.audioProbe.starts.length>=1);
  assert.equal(await toggle.textContent(),"Pause sound");
  assert.equal(await page.evaluate(()=>window.audioProbe.contexts[0].state),"running");
  await page.waitForFunction(()=>{
    const meter=window.audioProbe.analysers[0],wave=new Float32Array(meter.fftSize);
    meter.getFloatTimeDomainData(wave);return wave.some(x=>Math.abs(x)>.001);
  });
  assert.ok(media.some(path=>path.includes("/listening/")));

  const viewport=page.locator("#spatial-viewport canvas"),selector=page.locator("#sound-source");
  const locals=await selector.locator("option").evaluateAll(nodes=>nodes.filter(node=>node.value.startsWith("local/")).map(node=>node.value));
  await selector.selectOption(locals[1]);
  const far=await page.locator("#sound-meter").evaluate(node=>node.value);
  assert.equal(far,0);
  assert.match(await page.locator("#sound-credits").textContent(),/Collage recommendation/);
  await page.locator("#spatial-walk").click();
  await page.keyboard.down("KeyW");
  await page.waitForFunction(()=>Number(document.querySelector("#spatial-position").textContent.match(/Z (-?[\d.]+)/)[1])<4.2);
  await page.keyboard.up("KeyW");
  await page.waitForFunction(()=>document.querySelector("#sound-meter").value>.1);
  await page.waitForFunction(()=>window.audioProbe.panners.some(node=>node.panningModel==="HRTF"));
  assert.ok(media.some(path=>path.includes("/segments/")));
  await viewport.screenshot({path:join(out,"soundscape-walk.png"),animations:"disabled"});
  const beforeReplacement=await page.evaluate(()=>window.audioProbe.starts.length);
  const loadReplacement=page.waitForResponse(response=>response.url().endsWith("/media/listening/nature_003.ogg")&&response.ok());
  await page.locator("#sound-recording").selectOption("nature_003");
  await loadReplacement;
  await page.waitForFunction(count=>window.audioProbe.starts.length>count,beforeReplacement);
  await page.waitForFunction(()=>document.querySelector("#sound-credits").textContent.includes("Screened archive preview"));
  assert.ok(media.includes("/media/listening/nature_003.ogg"));
  await page.locator("#sound-recording").selectOption("mute");
  assert.equal(await page.locator("#sound-meter").evaluate(node=>node.value),0);
  await page.locator("#sound-recording").selectOption("nature_003");
  await page.locator("#sound-mix-global").fill(".28");
  await page.locator(".spatial-sound").screenshot({path:join(out,"spatial-sound-controls.png"),animations:"disabled"});
  await page.locator("#spatial-orbit").click();
  await page.locator("#sound-locate").click();
  const attachedObject=await page.locator("#spatial-object").inputValue();
  assert.ok(attachedObject);
  const height=page.getByRole("spinbutton",{name:"Position (m) Y",exact:true});
  await height.fill("5.5");await height.press("Tab");
  await page.locator("#spatial-object").selectOption("");

  const day=await viewport.evaluate(canvas=>canvas.toDataURL());
  await page.locator("#spatial-atmosphere").selectOption("haze");
  await page.waitForFunction(day=>document.querySelector("#spatial-viewport canvas").toDataURL()!==day,day);
  await viewport.screenshot({path:join(out,"warm-haze.png"),animations:"disabled"});
  const haze=await viewport.evaluate(canvas=>canvas.toDataURL());
  await page.locator("#spatial-atmosphere").selectOption("dusk");
  await page.waitForFunction(haze=>document.querySelector("#spatial-viewport canvas").toDataURL()!==haze,haze);
  await viewport.screenshot({path:join(out,"blue-dusk.png"),animations:"disabled"});
  await page.locator("#spatial-atmosphere").selectOption("daylight");
  const pending=page.waitForEvent("download");
  await page.locator("#spatial-export").click();
  const file=await pending;
  await file.saveAs(join(out,"spatial-soundscape.json"));
  const result=await json(join(out,"spatial-soundscape.json"));
  assert.ok(result.soundscape.requiresInteraction);
  assert.equal(result.soundscape.mix.global,.28);
  assert.equal(result.soundscape.emitters.find(row=>row.id===locals[1]).sound.id,"nature_003");
  assert.equal(result.soundscape.emitters.find(row=>row.id===locals[1]).defaultSound.origin,"Collage recommendation");
  const moved=result.soundscape.emitters.find(row=>row.id===locals[1]);
  assert.equal(moved.elementId,attachedObject);
  assert.equal(moved.position[1],5.5);
  assert.equal(result.atmosphere.mist,.08);
  assert.equal(result.materials.length,4);
  await toggle.click();
  await page.waitForFunction(()=>window.audioProbe.contexts[0].state==="suspended");
  assert.equal(await toggle.textContent(),"Enable sound");
  await toggle.click();
  await page.waitForFunction(()=>window.audioProbe.contexts[0].state==="running");
  await page.setViewportSize({width:390,height:850});
  await page.waitForFunction(()=>document.querySelector("#spatial-viewport canvas").width<450);
  if(await page.evaluate(()=>document.documentElement.scrollWidth)>390){
    console.log("overflow",await page.locator("body *").evaluateAll(nodes=>nodes
      .filter(node=>node.getBoundingClientRect().right>391)
      .slice(0,16).map(node=>[node.id||node.className,node.getBoundingClientRect().right])));
  }
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
  assert.deepEqual(bad,[]);
  console.log("No autoplay or prefetch; real Ogg decode and nonzero PCM; global bed, two regional zones, four matched emitters; camera attenuation and HRTF, replacement/mute, atmosphere, JSON export and 390 px layout passed.");
}finally{await browser.close();server.close();}
