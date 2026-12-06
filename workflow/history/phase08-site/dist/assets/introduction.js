import {data,el,errorNotice,frame,link} from "./shared.js";

frame();
const band=document.getElementById("collection-band");
data("overview").then(summary=>{
  const entries=[
    ["Impressionist Paintings",summary.impressionist,summary.development+" development paintings · "+summary.held_out+" held out","impressionist"],
    ["Abstract Composition",summary.abstract,summary.prototype_art+" references used in the prototype","abstract"],
    ["Natural Landscape Audio",summary.audio,summary.audio_categories+" categories · screened for speech and music","audio"],
  ];
  for(const [name,count,description,type] of entries) {
    const item=link("","/archive/?dataset="+type,"collection-item");
    item.append(el("span","stat",count),el("strong","",name),el("span","muted",description));
    band.append(item);
  }
}).catch(error=>errorNotice(band,error));
