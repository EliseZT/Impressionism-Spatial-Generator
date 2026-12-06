import assert from "node:assert/strict";
import {readFile,writeFile} from "node:fs/promises";
import evidence from "./studio-production/spatial-src/engine/hybrid-data.mjs";
import {analyzeCollage} from "./studio-production/spatial-src/engine/composition-analysis.mjs";
import {integrateComposition} from "./studio-production/spatial-src/engine/integrated-composition.mjs";
import {generateHybrid,initial} from "./studio-production/spatial-src/engine/hybrid-engine.mjs";
import {checkPassage,navigationBounds,passageFor} from "./studio-production/spatial-src/navigation.mjs";
const file="./work/studio-production/holdout-index.json";
const rows=Object.values(JSON.parse(await readFile(file)));
assert.equal(rows.length,8);
for(const row of rows)evidence.fragments[row.id]={id:row.id,paintingId:row.painting_id,size:row.dimensions,
 features:row.features,matches:row.matches.weighted,category:row.category,title:row.title,thumb:"/"+row.thumbnail};
const cases=[];
for(const [caseIndex,primary] of ["P01","P02","P04","P06","P08"].entries()){
 const selected=Array.from({length:4},(_,i)=>rows[(i+caseIndex*2)%rows.length]);
 const placements=[[230,238,370,-12],[650,277,295,19],[495,463,260,-18],[743,459,128,24]];
 const layers=selected.map((row,zIndex)=>{
   const [w,h]=row.dimensions,[centerX,centerY,width,angleDegrees]=placements[zIndex];
   assert.ok(row.matches.weighted[0].eligible,row.id);
   return {instanceId:"holdout-"+caseIndex+"-"+zIndex,fragmentId:row.id,category:row.category,sourceDimensions:{width:w,height:h},
    paintingId:row.painting_id,zIndex,sourceAsset:"/"+row.asset,crop:{x:0,y:0,width:w,height:h},
    transform:{centerX,centerY,scaleX:width/w,scaleY:width/w,angleDegrees,opacity:1},
    compositionReference:{id:row.matches.weighted[0].id},audioRecommendation:{id:row.audio[0].id}};
 });
 const collage={schema:"inhabiting-perception.collage/v1",canvas:{width:960,height:680,background:"#f8f7f1"},layers};
 const start=performance.now(),analysis=analyzeCollage(collage,evidence);
 const composition=integrateComposition(analysis,evidence,{primary});
 const settings=initial(),passage=passageFor(settings.globals.span,2.4);
 const geometry=generateHybrid(analysis,evidence,settings,{composition,extraVoids:[passage.zone],opacityShapes:true});
 assert.equal(geometry.spatialSkeleton.topology,primary);
 assert.deepEqual(composition.modules.map(m=>m.referenceId),layers.map(l=>l.compositionReference.id));
 const clear=checkPassage(passage,navigationBounds(geometry,passage));
 assert.ok(clear,primary);
 assert.equal(geometry.validation.detached,0);
 cases.push({collage,primary,geometryCount:geometry.elements.length,clear,baselineEngineMs:Math.round(performance.now()-start)});
}
await writeFile("work/studio-production/holdout-verification.json",JSON.stringify(cases,null,2)+"\n");
console.log("Frozen prototype passed all five spatial grammars on eight previously unused painting originals.");
