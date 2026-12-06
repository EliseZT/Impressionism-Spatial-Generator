import starter from "../outputs/inhabiting-perception-phase-06/translation-starter.mjs";
import {defaults,translate,validateCollage} from "../outputs/inhabiting-perception-phase-06/translation.mjs";
const input=validateCollage(starter.collage);
for(const spacing of [.52,.65,.73,.85,1]){
 const m=translate(input,{...defaults,overrides:{},planSpacing:spacing});
 console.log({spacing,stacks:m.stacks.length,stairs:m.stairs.length,elevations:m.decks.map(d=>d.top),gaps:m.stairs.map(s=>s.run.toFixed(2))});
}
