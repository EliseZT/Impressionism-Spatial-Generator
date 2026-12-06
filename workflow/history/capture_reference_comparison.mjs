import {resolve,join,dirname} from "node:path";
import {createRequire} from "node:module";
import {writeFile,readFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";
import {chromium} from "./phase06-build/node_modules/playwright-core/index.mjs";

const cwd=resolve("."),work=join(cwd,"work"),deps=join(work,"phase06-build");
const engine=join(work,"phase08-site","spatial-src","engine").replaceAll("\\","/");
const older=join(work,"reference-before","spatial-src","engine").replaceAll("\\","/");
const require=createRequire(join(deps,"package.json")),{build}=require("esbuild");
const source=`
import data from ${JSON.stringify(engine+"/hybrid-data.mjs")};
import {analyzeCollage} from ${JSON.stringify(engine+"/composition-analysis.mjs")};
import {integrateComposition} from ${JSON.stringify(engine+"/integrated-composition.mjs")};
import {generateHybrid,initial} from ${JSON.stringify(engine+"/hybrid-engine.mjs")};
import {generateHybrid as before} from ${JSON.stringify(older+"/hybrid-engine.mjs")};
import {translateComposition} from ${JSON.stringify(older+"/constructivist.mjs")};
import {createRenderer} from ${JSON.stringify(engine+"/hybrid-renderer.mjs")};
import {makeCropMask} from ${JSON.stringify(engine+"/collage-relations.mjs")};
import {samplePaint} from ${JSON.stringify(engine+"/collage-materials.mjs")};
import {passageFor} from ${JSON.stringify(engine.replace(/\/engine$/,"")+"/navigation.mjs")};
const analysis=analyzeCollage(data.defaultCollage,data);
const passage=passageFor(16,2.4),geometry={};
const previous=translateComposition(analysis,data),config=initial();
config.focus=previous.curation.referenceId??"";
geometry.before=before(analysis,data,config,{composition:previous,extraVoids:[passage.zone]});
async function prepare(){
const masks=new Map(),colors=new Map();
await Promise.all(analysis.anchors.map(async ({fragment,layer})=>{
  const image=new Image();image.src=fragment.thumb;await image.decode();
  masks.set(layer.instanceId,makeCropMask(image,layer));
  const sample=samplePaint(image,layer);if(sample)colors.set(layer.instanceId,sample.palette);
}));
for(const primary of ["P02","P04","P08"]){
  const composition=integrateComposition(analysis,data,{primary},colors,masks);
  geometry[primary]=generateHybrid(analysis,data,initial(),{composition,extraVoids:[passage.zone]});
}
const renderer=createRenderer(document.querySelector("#stage"),{onSelect:()=>{},onTransform:()=>{}});
renderer.setDisplay("clay");
renderer.setAtmosphere({mist:.02,lightLevel:.84,warmth:.47,roughness:.89});
renderer.setGrid(false);
window.renderSample=(key)=>{
  const scene=geometry[key];
  renderer.render({...scene,summary:{...scene.summary,top:8.2}},null,false);
  renderer.fit(15.5);
  renderer.setView("Orthographic");
  return {count:scene.elements.length,connections:scene.validation?.connections??scene.summary.bridges,
    connectionMeasure:scene.validation?"verified segment joints":"cross-level links"};
};
}
prepare();
`;
const built=await build({stdin:{contents:source,resolveDir:work,loader:"js"},nodePaths:[join(deps,"node_modules")],
  bundle:true,minify:true,format:"iife",write:false});
const html=join(work,"reference-comparison.html"),out=resolve("outputs/inhabiting-perception-reference-translation");
await writeFile(html,'<!doctype html><body style="margin:0"><div id="stage" style="width:960px;height:610px"></div><script>'+
  built.outputFiles[0].text.replace(/<\/script/gi,"<\\/script")+"</script>");
const browser=await chromium.launch({headless:true,args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
try{
  const page=await browser.newPage({viewport:{width:960,height:610}});
  await page.goto(pathToFileURL(html).href);
  await page.waitForFunction(()=>window.renderSample);
  const samples={};
  for(const key of ["before","P02","P04","P08"]){
    samples[key]=await page.evaluate(name=>window.renderSample(name),key);
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    await page.locator("#stage canvas").screenshot({path:join(work,"reference-sample-"+key+".png")});
  }
  await writeFile(join(out,"controlled-comparison-metrics.json"),JSON.stringify(samples,null,2)+"\n");
}finally{await browser.close();}
