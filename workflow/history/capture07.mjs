import assert from "node:assert/strict";
import {readFile,writeFile,mkdir} from "node:fs/promises";
import {resolve,join} from "node:path";
import {pathToFileURL} from "node:url";
import {createHash} from "node:crypto";
import {build} from "./phase06-build/node_modules/esbuild/lib/main.js";
import {chromium} from "./phase06-build/node_modules/playwright-core/index.mjs";
import {constants,createComposition,setups} from "../outputs/inhabiting-perception-phase-07/composition.mjs";

const out=resolve("outputs/inhabiting-perception-phase-07");
const source=await readFile(join(out,"source-collage.json"),"utf8");
const collage=JSON.parse(source);
const digest=value=>createHash("sha256").update(value).digest("hex");
const layout=collage.layers.map(({fragment_id,center_xz,rotation_y_degrees,opacity,layer_order,bounding_size_xz})=>
  ({fragment_id,center_xz,rotation_y_degrees,opacity,layer_order,bounding_size_xz}));
const layoutId=digest(JSON.stringify(layout));
const models=setups.map(setup=>createComposition(collage,setup));
const random=models.find(model=>model.matching==="random");
const weighted=models.find(model=>model.grammar==="constructivist"&&model.matching==="weighted");
assert.equal(random.grammar,weighted.grammar);
assert.deepEqual(random.transforms.map(x=>x.anchor),weighted.transforms.map(x=>x.anchor));
assert.ok(random.transforms.every((x,i)=>x.reference!==weighted.transforms[i].reference));
assert.ok(models[0].transforms.every(item=>item.reference===null));
for(const model of models) {
  assert.equal(model.items.length>0,true);
  assert.equal(JSON.stringify(model).includes("null"),true);
  assert.deepEqual(model,createComposition(collage,model));
  for(const item of model.items) {
    if(item.primitive==="strip") assert.ok(item.points.every(point=>point.every(Number.isFinite)));
    else assert.ok([item.x,item.y,item.z,item.h].every(Number.isFinite));
  }
}
const renderer=await build({entryPoints:[resolve("work/render07.mjs")],nodePaths:[resolve("work/phase06-build/node_modules")],
  bundle:true,format:"iife",platform:"browser",minify:true,write:false});
const harness=resolve("work/render07.html");
await writeFile(harness,"<!doctype html><html><style>body{margin:0;overflow:hidden}canvas{display:block}</style><body><script>"+
  renderer.outputFiles[0].text.replace(/<\/script/gi,"<\\/script")+"</script></html>");
await mkdir(join(out,"screenshots"),{recursive:true});
const browser=await chromium.launch({headless:true,args:["--use-angle=swiftshader"]});
const files=[];
try {
  const page=await browser.newPage({viewport:{width:constants.viewport[0],height:constants.viewport[1]}});
  const errors=[];
  page.on("pageerror",error=>errors.push(String(error)));
  await page.goto(pathToFileURL(harness).href);
  await page.waitForFunction(()=>typeof window.renderExperiment==="function");
  for(const model of models){
    for(const name of Object.keys(constants.cameras)){
      const statistics=await page.evaluate(({model,name})=>window.renderExperiment(model,name),{model,name});
      assert.equal(statistics.elements,model.items.length);
      assert.ok(statistics.triangles>0);
      const path="screenshots/"+model.id+"-"+name+".png";
      const buffer=await page.screenshot({path:join(out,path)});
      files.push({condition:model.id,camera:name,path,sha256:digest(buffer),...statistics});
    }
  }
  assert.equal(new Set(files.map(file=>file.sha256)).size,files.length);
  assert.deepEqual(errors,[]);
} finally {
  await browser.close();
}

const param={
  schema:"controlled-spatial-comparison/v1",
  source_collage_sha256:digest(source),
  source_collage_layout_sha256:layoutId,
  source_preview_sha256:digest(await readFile(join(out,"source-collage.png"))),
  same_collage_for_all_conditions:true,
  constants,
  collage_layers:layout,
  comparison:{main_conditions:setups.slice(0,4).map(x=>x.id),
              matching_only:{fixed_grammar:"constructivist",feature_based_id:weighted.id,random_id:random.id,
                             phase04_seed:collage.phase04_random_seed}},
  models,
  screenshots:files,
};
await writeFile(join(out,"experiment-parameters.json"),JSON.stringify(param,null,2)+"\n");
console.log(JSON.stringify(models.map(model=>({id:model.id,members:model.items.length,
  references:model.transforms.map(row=>row.reference)})),null,2));
console.log("Saved and verified "+files.length+" distinct screenshots.");
