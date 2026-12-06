import {data,el,errorNotice,external,frame,image,label,link,media,options} from "./shared.js";

frame();
const $=id=>document.getElementById(id);
const query=new URLSearchParams(location.search);
const sidebar=$("fragment-list"), result=$("atlas-result");
const search=$("fragment-search"), category=$("fragment-category");
const catalogFilter=["painting","reference","audio"].find(key=>query.has(key));
const catalogId=query.get(catalogFilter);
const preferred=query.get("fragment")??"painting_141_sem_001";
let fragments=[], pictures=new Map(), recordings=new Map();
let filtered=[], selected=null, mode=query.get("mode")==="random"?"random":"weighted";

function related(row) {
  if(catalogFilter==="painting") return row.painting_id===catalogId;
  if(catalogFilter==="reference") return Object.values(row.matches).flat().some(hit=>hit.id===catalogId);
  if(catalogFilter==="audio") return row.audio.some(hit=>hit.id===catalogId);
  return true;
}

function showList() {
  const term=search.value.trim().toLowerCase();
  filtered=fragments.filter(row=>related(row)&&(!category.value||row.category===category.value)&&
    (!term||[row.id,row.painting_id,row.title,row.artist,row.category].join(" ").toLowerCase().includes(term)));
  if(!filtered.some(row=>row.id===selected)) selected=filtered.find(row=>row.id===preferred)?.id??filtered[0]?.id??null;
  sidebar.replaceChildren();
  $("fragment-count").textContent=filtered.length+" fragments";
  for(const row of filtered){
    const node=el("button","fragment-link");
    node.type="button";
    node.dataset.id=row.id;
    node.append(image(row.asset,""));
    const words=el("span","fragment-label");
    words.append(el("strong","",label(row.category)),el("span","muted",row.id));
    node.append(words);
    node.addEventListener("click",()=>{
      selected=row.id;
      showSelected();
      result.focus({preventScroll:true});
    });
    sidebar.append(node);
  }
  showSelected();
}

function showSelected() {
  for(const button of sidebar.querySelectorAll("button")) {
    if(button.dataset.id===selected) button.setAttribute("aria-current","true");
    else button.removeAttribute("aria-current");
  }
  result.replaceChildren();
  const row=filtered.find(item=>item.id===selected);
  if(!row){
    result.append(el("p","notice","No fragments match the current selection."));
    return;
  }
  result.tabIndex=-1;
  const current=new URL(location.href);
  current.searchParams.set("fragment",selected);
  if(mode==="random") current.searchParams.set("mode",mode);
  else current.searchParams.delete("mode");
  history.replaceState(null,"",current);
  const hero=el("section","fragment-study");
  const artwork=el("div","fragment-stage");
  artwork.append(image(row.asset,"Isolated fragment from "+row.title,"eager"));
  const identification=el("div","fragment-intro");
  identification.append(el("p","label blue",row.id),
    el("h2","",label(row.category)),el("p","",row.title),el("p","muted",row.artist),
    link("Source painting","/archive/?dataset=impressionist&item="+row.painting_id,"inline-link"),
    link("Open in Collage Studio","/studio/?fragment="+row.id,"inline-link atlas-studio-link"));
  hero.append(artwork,identification);
  result.append(hero);
  addCompositions(row);
  addSounds(row);
}

function addCompositions(row) {
  const region=el("section","matches");
  const heading=el("div","section-heading");
  heading.append(el("h2","","Composition references"));
  const selector=el("div","segmented");
  selector.setAttribute("role","group");
  selector.setAttribute("aria-label","Composition matching method");
  for(const [key,title] of [["weighted","Feature-based"],["random","Random baseline"]]){
    const button=el("button","",title);
    button.type="button";
    button.setAttribute("aria-pressed",String(mode===key));
    button.addEventListener("click",()=>{
      mode=key;
      showSelected();
      result.querySelector('[aria-pressed="true"]')?.focus();
    });
    selector.append(button);
  }
  heading.append(selector);
  region.append(heading,el("p","muted match-note",mode==="weighted"?
    "Ranked by weighted visual feature distance. Lower distances indicate closer feature values.":
    "Five seeded draws in their original random order. Distances are shown for comparison."));
  const items=el("div","match-grid");
  for(const [index,hit] of row.matches[mode].entries()){
    const art=pictures.get(hit.id);
    const item=el("article","match-card");
    const mediaLink=link("","/archive/?dataset=abstract&item="+hit.id,"match-art");
    mediaLink.setAttribute("aria-label","View "+art.title+" in the archive");
    mediaLink.append(image(art.asset,art.title),el("span","rank",index+1));
    const info=el("div","match-copy");
    info.append(el("p","record-meta",hit.id),link(art.title,mediaLink.href,"match-title"),
      el("p","muted",art.artist),el("p","match-distance",hit.distance.toFixed(3)+" distance"));
    if(!hit.eligible) info.append(el("p","caution","Low coverage · "+Math.round(hit.coverage*100)+"%"));
    if(mode==="weighted"&&hit.strengths.length) info.append(el("p","match-reason",
      "Closest in "+hit.strengths.map(label).join(", ").toLowerCase()+
      (hit.difference?". Largest gap in "+label(hit.difference).toLowerCase()+".":".")));
    item.append(mediaLink,info);
    items.append(item);
  }
  region.append(items);
  result.append(region);
}

function addSounds(row) {
  const region=el("section","matches sounds");
  region.append(el("h2","","Sound recommendations"),el("p","muted match-note",
    "ImageBind cosine ranking within "+row.allowed_audio_categories.map(label).join(", ").toLowerCase()+
    " after speech and music screening. Each player auditions the highest-scoring two-second window in its recording."));
  for(const [index,track] of row.audio.entries()){
    const audio=recordings.get(track.id);
    const item=el("article","sound-row");
    item.append(el("span","sound-rank",index+1));
    const info=el("div","sound-info");
    info.append(link(audio.title,"/archive/?dataset=audio&item="+track.id,"match-title"),
      el("p","muted",label(track.category)+" · "+track.id+" · "+track.start.toFixed(1)+" s in source"));
    item.append(info,el("span","score",track.score.toFixed(3)+" cosine"),media(track.clip,"Audition "+audio.title));
    region.append(item);
  }
  result.append(region);
}

search.addEventListener("input",showList);
category.addEventListener("change",showList);
if(catalogFilter){
  const banner=el("div","relation");
  banner.append(el("span","","Archive selection · "+catalogId),link("Clear selection","/atlas/","inline-link"));
  $("main").querySelector(".page-head").append(banner);
}

Promise.all([data("atlas"),data("abstract"),data("audio")]).then(([rows,abstract,sounds])=>{
  fragments=rows;
  pictures=new Map(abstract.map(row=>[row.id,row]));
  recordings=new Map(sounds.map(row=>[row.id,row]));
  options(category,new Set(rows.filter(related).map(row=>row.category)));
  showList();
  const active=sidebar.querySelector('[aria-current="true"]');
  if(active) sidebar.scrollTop=Math.max(0,active.offsetTop-45);
}).catch(error=>errorNotice(result,error));
