const pages = [
  ["introduction","Introduction","/"],
  ["archive","Dataset Archive","/archive/"],
  ["atlas","Atlas","/atlas/"],
  ["studio","Collage Studio","/studio/"],
];

export const datasetNames = {
  impressionist:"Impressionist Paintings",
  abstract:"Abstract Composition",
  audio:"Natural Landscape Audio",
};

const names = {
  open_land:"Open land", sky_cloud:"Sky and clouds", treeline:"Tree line",
  abstract_region:"Abstract region", negative_space:"Low activity",
};

export function label(value) {
  return names[value] ?? value?.replaceAll("_"," ").replace(/^./,text=>text.toUpperCase()) ?? "";
}

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

export function link(text, path, className) {
  const node = el("a",className,text);
  node.href = path;
  return node;
}

export function external(text,path,className="inline-link") {
  if (!path) return el("span","muted","Source unavailable");
  try {
    const url=new URL(path);
    if (!["https:","http:"].includes(url.protocol)) throw new Error();
    const node=link(text,url.href,className);
    node.target="_blank";
    node.rel="noopener noreferrer";
    return node;
  } catch {
    return el("span","muted","Source unavailable");
  }
}

export function image(path, alt, loading="lazy") {
  const node=el("img");
  node.src="/"+path;
  node.alt=alt;
  node.loading=loading;
  node.decoding="async";
  return node;
}

export function media(path, text, formats) {
  const node=el("audio");
  node.controls=true;
  node.preload="none";
  node.setAttribute("aria-label",text);
  if (formats) for (const extension of formats) {
    const source=el("source");
    source.src="/"+path.replace(/\.ogg$/,"."+extension);
    source.type=extension==="mp3"?"audio/mpeg":"audio/ogg";
    node.append(source);
  }
  else node.src="/"+path;
  return node;
}

const requests = new Map();
export function data(name) {
  if(!requests.has(name)) requests.set(name,fetch("/data/"+name+".json").then(response=>{
    if(!response.ok) throw new Error("Data could not be loaded.");
    return response.json();
  }).catch(error=>{requests.delete(name);throw error;}));
  return requests.get(name);
}

export function options(select, values, emptyLabel="All categories") {
  const selected=select.value;
  select.replaceChildren(new Option(emptyLabel,""));
  for(const value of [...values].sort((a,b)=>label(a).localeCompare(label(b)))) select.add(new Option(label(value),value));
  if([...select.options].some(option=>option.value===selected)) select.value=selected;
}

export function errorNotice(target, error) {
  const item=el("p","notice",error.message+" Reload the page to try again.");
  item.setAttribute("role","alert");
  target.replaceChildren(item);
}

export function frame() {
  const page=document.body.dataset.page;
  const header=el("header","header");
  const inner=el("div","shell header-inner");
  const mark=link("Inhabiting Perception","/","wordmark");
  const nav=el("nav","top-nav");
  nav.setAttribute("aria-label","Main navigation");
  for(const [id,title,path] of pages){
    const item=link(title,path);
    if(id===page) item.setAttribute("aria-current","page");
    nav.append(item);
  }
  inner.append(mark,nav);
  header.append(inner);
  document.getElementById("masthead").append(link("Skip to content","#main","skip-link"),header);
  const footer=el("footer","footer");
  const layout=el("div","shell footer-inner");
  layout.append(link("Inhabiting Perception","/","wordmark"),link("Dataset Credits","/credits/","inline-link"));
  footer.append(layout);
  document.getElementById("footer").append(footer);
  document.addEventListener("play",event=>{
    if(event.target instanceof HTMLAudioElement) for(const node of document.querySelectorAll("audio")) {
      if(node!==event.target) node.pause();
    }
  },true);
}
