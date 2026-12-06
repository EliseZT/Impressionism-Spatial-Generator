import assert from "node:assert/strict";
import {readFile,writeFile} from "node:fs/promises";
import {resolve,join} from "node:path";
import {pathToFileURL} from "node:url";
import {createHash} from "node:crypto";
import {build} from "./phase06-build/node_modules/esbuild/lib/main.js";
import {chromium} from "./phase06-build/node_modules/playwright-core/index.mjs";

const phase=resolve("outputs/inhabiting-perception-phase-07");
const original=resolve("outputs/inhabiting-perception-phase-07-materials");
const output=process.argv[2]?resolve(process.argv[2]):original;
const revision=original!==output;
const previous=JSON.parse(await readFile(join(phase,"experiment-parameters.json"),"utf8"));
const config=JSON.parse(await readFile(join(output,"material-config.json"),"utf8"));
const model=previous.models.find(model=>model.id===config.model_id);
assert.equal(model.items.length,78);
const hash=value=>createHash("sha256").update(value).digest("hex");
const tileURLs={};
for(const [key,entry] of Object.entries(config.materials)){
  const tile=await readFile(join(output,entry.tile_path));
  tileURLs[key]="data:image/png;base64,"+tile.toString("base64");
  entry.tile_sha256=hash(tile);
  if(entry.color_tile_path){
    const color=await readFile(join(output,entry.color_tile_path));
    tileURLs[key+":color"]="data:image/png;base64,"+color.toString("base64");
    entry.color_tile_sha256=hash(color);
  }
}
const bundle=await build({entryPoints:[resolve("work/render07.mjs")],nodePaths:[resolve("work/phase06-build/node_modules")],
  bundle:true,format:"iife",platform:"browser",minify:true,write:false});
const harness=resolve("work/render-materials.html");
await writeFile(harness,"<!doctype html><html><style>body{margin:0;overflow:hidden}canvas{display:block}</style><body><script>"+
  bundle.outputFiles[0].text.replace(/<\/script/gi,"<\\/script")+"</script></html>");
const browser=await chromium.launch({headless:true,args:["--use-angle=swiftshader"]});
try {
  const [width,height]=previous.constants.viewport;
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:config.pixel_ratio});
  const errors=[];
  page.on("pageerror",error=>errors.push(String(error)));
  page.on("console",message=>{if(message.type()==="error") errors.push(message.text());});
  await page.goto(pathToFileURL(harness).href);
  await page.waitForFunction(()=>typeof window.prepareMaterialStudy==="function");
  await page.evaluate(async ({config,tileURLs})=>window.prepareMaterialStudy(config,tileURLs),{config,tileURLs});
  const variants=revision?[["brushed","04-chromatic-brushwork.png","Enhanced chromatic brushwork"]]:[
    ["neutral","01-neutral.png","Neutral material"],
    ["pigment","02-painting-palette.png","Painting palette"],
    ["brushed","03-palette-and-brushwork.png","Painting palette and brushwork"],
  ];
  const shots=[];
  const rendered=[];
  for(const [mode,file,label] of variants){
    const result=await page.evaluate(({model,mode,camera})=>window.renderExperiment(model,camera,mode),
      {model,mode,camera:config.camera});
    assert.equal(result.elements,model.items.length);
    const screenshot=await page.screenshot({path:join(output,file),scale:"device"});
    shots.push({variant:mode,label,file,screenshot_sha256:hash(screenshot),
                elements:result.elements,triangles:result.triangles});
    rendered.push(result);
  }
  if(revision){
    const before=JSON.parse(await readFile(join(original,"material-parameters.json"),"utf8"));
    assert.equal(before.geometry_sha256,hash(JSON.stringify(model.items)));
    assert.equal(before.bump_scale,config.bump_scale);
    assert.deepEqual(before.material_assignments,rendered[0].assignments.map((entry,geometry_index)=>({geometry_index,...entry})));
    assert.equal(before.screenshots[2].triangles,rendered[0].triangles);
    assert.notEqual(before.screenshots[2].screenshot_sha256,shots[0].screenshot_sha256);
  }else{
    assert.deepEqual(rendered[1],rendered[2]);
    assert.equal(rendered[0].triangles,rendered[1].triangles);
    assert.equal(new Set(shots.map(shot=>shot.screenshot_sha256)).size,3);
  }
  if(errors.length) throw new Error(errors.join("\n"));
  const parameters={
    ...config,geometry_sha256:hash(JSON.stringify(model.items)),source_collage_sha256:previous.source_collage_sha256,
    shared_scene:previous.constants,render_pixels:[width*config.pixel_ratio,height*config.pixel_ratio],
    model_material_roughness:previous.constants.material.roughness,model_material_metalness:0,
    material_assignments:rendered[revision?0:1].assignments.map((entry,geometry_index)=>({geometry_index,...entry})),
    screenshots:shots,
  };
  await writeFile(join(output,"material-parameters.json"),JSON.stringify(parameters,null,2)+"\n");
  console.log("Rendered and verified "+shots.length+" material variant(s) with fixed geometry, framing and lighting.");
} finally {
  await browser.close();
}
