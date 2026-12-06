import {data,datasetNames,el,errorNotice,external,frame,image,label,link,media,options} from "./shared.js";

frame();
const $=id=>document.getElementById(id);
const query=new URLSearchParams(location.search);
const dataset=Object.hasOwn(datasetNames,query.get("dataset"))?query.get("dataset"):"impressionist";
const isAudio=dataset==="audio";
const search=$("archive-search"), category=$("archive-category"), prototype=$("prototype-only");
const grid=$("record-grid"), pages=$("pagination"), modal=$("record-modal");
const pageSize=24;
let records=[];
let page=1;

function showRecord(row) {
  const content=$("record-detail");
  content.replaceChildren();
  const show=el("div","record-detail");
  if(row.asset && !isAudio){
    const artwork=el("div","detail-image");
    artwork.append(image(row.asset,row.title,"eager"));
    show.append(artwork);
  }
  const info=el("div","detail-info");
  info.append(el("p","label blue",row.id),el("h2","",row.title),
    el("p","muted",isAudio?row.author:[row.artist,row.date].filter(Boolean).join(" · ")));
  const facts=el("dl","facts");
  const attributes=isAudio?[
    ["Category",label(row.category)],["Original duration",row.duration==null?"Unavailable":row.duration+" seconds"],["License",row.license],
  ]:[["Category",label(row.category)],["Provider",row.provider],["License in source catalog",row.license]];
  if(row.prototype) attributes.push(["Subset",row.subset_label??"Prototype recording"]);
  for(const [key,value] of attributes) facts.append(el("dt","",key),el("dd","",value??"Unavailable"));
  info.append(facts);
  if(isAudio && row.asset) {
    info.append(el("p","muted","Preview · up to the first 12 seconds of the source, downmixed to mono"),
      media(row.asset,"Preview for "+row.title));
  }
  const links=el("div","actions");
  links.append(external("Original source",row.source));
  if(row.license_url) links.append(external("License terms",row.license_url));
  if(row.prototype) links.append(link("Find in Atlas","/atlas/?"+(isAudio?"audio":dataset==="abstract"?"reference":"painting")+"="+encodeURIComponent(row.id),"inline-link"));
  info.append(links);
  show.append(info);
  content.append(show);
  const current=new URL(location.href);
  current.searchParams.set("item",row.id);
  history.replaceState(null,"",current);
  if(!modal.open) modal.showModal();
}

function card(row) {
  const item=el("article",isAudio?"record-card audio-card":"record-card");
  const open=el("button","record-open");
  open.type="button";
  open.setAttribute("aria-label","View record for "+row.title);
  if(!isAudio) {
    const visual=el("div","art-frame");
    visual.append(image(row.asset,row.title));
    open.append(visual);
  }
  const words=el("div","record-copy");
  const meta=el("p","record-meta");
  meta.append(el("span","",row.id),el("span","",label(row.category)));
  words.append(meta,el("h2","record-title",row.title),el("p","muted",
    isAudio?[row.author,label(row.category)].filter(Boolean).join(" · "):[row.artist,row.date].filter(Boolean).join(" · ")));
  if(row.prototype) words.append(el("p","subset-mark",row.subset_label??"Prototype recording"));
  open.append(words);
  open.addEventListener("click",()=>showRecord(row));
  item.append(open);
  if(isAudio && row.asset) {
    const listening=el("div","record-listen");
    listening.append(media(row.asset,"Listen to "+row.title));
    item.append(listening);
  }
  return item;
}

function display() {
  const term=search.value.trim().toLowerCase();
  const filtered=records.filter(row=>{
    if(category.value && row.category!==category.value) return false;
    if(prototype.checked && !row.prototype) return false;
    return !term || [row.id,row.title,row.artist,row.author,row.category].filter(Boolean).join(" ").toLowerCase().includes(term);
  });
  const totalPages=Math.max(1,Math.ceil(filtered.length/pageSize));
  page=Math.min(page,totalPages);
  const start=(page-1)*pageSize;
  grid.replaceChildren();
  pages.replaceChildren();
  grid.classList.toggle("is-audio",isAudio);
  $("archive-count").textContent=filtered.length?
    "Showing "+(start+1)+"–"+Math.min(start+pageSize,filtered.length)+" of "+filtered.length+" records":"0 matching records";
  if(!filtered.length) grid.append(el("p","notice","No records match the current filters."));
  for(const row of filtered.slice(start,start+pageSize)) grid.append(card(row));
  if(totalPages>1) {
    for(const [text,step] of [["Previous",-1],["Next",1]]) {
      const button=el("button","button outline",text);
      button.type="button";
      button.disabled=step===-1?page===1:page===totalPages;
      button.addEventListener("click",()=>{
        page+=step;
        display();
        $("archive-count").scrollIntoView({block:"start"});
      });
      if(step===1) pages.append(el("span","muted","Page "+page+" of "+totalPages));
      pages.append(button);
    }
  }
  const updated=new URL(location.href);
  updated.searchParams.delete("status");
  for(const [key,value] of [["q",search.value],["category",category.value],["prototype",prototype.checked?"1":""]]) {
    if(value) updated.searchParams.set(key,value);
    else updated.searchParams.delete(key);
  }
  history.replaceState(null,"",updated);
}

for(const input of [search,category,prototype]) input.addEventListener(input===search?"input":"change",()=>{
  page=1;
  display();
});
modal.addEventListener("close",()=>{
  modal.querySelector("audio")?.pause();
  const current=new URL(location.href);
  current.searchParams.delete("item");
  history.replaceState(null,"",current);
});

Promise.all([data(dataset),data("overview")]).then(([rows,overview])=>{
  records=rows;
  for(const [id,title] of Object.entries(datasetNames)){
    const tab=link("","/archive/?dataset="+id);
    tab.append(el("span","",title),el("span","tab-count",overview[id]));
    if(id===dataset) tab.setAttribute("aria-current","page");
    $("collections").append(tab);
  }
  $("collection-note").textContent=isAudio?"Recordings screened for speech and music · 12-second previews":"Select a record to see its source and catalog details.";
  options(category,new Set(records.map(row=>row.category)));
  search.value=query.get("q")??"";
  if([...category.options].some(option=>option.value===query.get("category"))) category.value=query.get("category");
  prototype.checked=query.get("prototype")==="1";
  display();
  const item=records.find(row=>row.id===query.get("item"));
  if(item) showRecord(item);
}).catch(error=>errorNotice(grid,error));
