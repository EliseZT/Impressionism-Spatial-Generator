import {DatabaseSync} from "node:sqlite";
import {pathToFileURL} from "node:url";
import assert from "node:assert/strict";
const root="D:/桌面/skills/workflow demo/Local Reference Studio";
const load=path=>import(pathToFileURL(root+"/spatial-src/"+path).href);
const [{default:data},{analyzeCollage},{integrateComposition},{generateHybrid,normalizeSettings},{passageFor,navigationBounds,checkPassage}]=await Promise.all([
 load("engine/hybrid-data.mjs"),load("engine/composition-analysis.mjs"),load("engine/integrated-composition.mjs"),
 load("engine/hybrid-engine.mjs"),load("navigation.mjs"),
]);
const db=new DatabaseSync(root+"/studio-data/studio.sqlite3",{readOnly:true});
const getRows=table=>db.prepare("select record from "+table).all().map(r=>JSON.parse(r.record));
const installed=getRows("assets").filter(row=>row.importBatch==="studio-validation-20-layered-collages/v1");
const batch=getRows("projects").filter(row=>row.importBatch==="studio-validation-20-layered-collages/v1");
assert.equal(installed.length,128);assert.equal(batch.length,20);
for(const row of installed)data.fragments[row.id]={id:row.id,paintingId:row.painting_id,title:row.name,
 category:row.category,size:row.dimensions,features:row.features,matches:row.matches.weighted};
for(const project of batch){
 const {collage,spatial}=project;
 const analyzed=analyzeCollage(collage,data);
 const settings=normalizeSettings(spatial.settings,analyzed);
 const composition=integrateComposition(analyzed,data,spatial.composition.parameters);
 const passage=passageFor(settings.globals.span,spatial.navigation.passageWidth);
 const geometry=generateHybrid(analyzed,data,settings,{composition,extraVoids:[passage.zone],opacityShapes:true});
 assert.equal(geometry.spatialSkeleton.topology,spatial.composition.parameters.primary);
 assert.deepEqual(composition.modules.map(r=>r.referenceId),collage.layers.map(r=>r.compositionReference.id));
 assert.ok(geometry.elements.length>0);
 assert.ok(checkPassage(passage,navigationBounds(geometry,passage)));
}
console.log("Installed translation engine verified all 20 projects with the original prototypes, 128 reference assignments, and clear routes.");
