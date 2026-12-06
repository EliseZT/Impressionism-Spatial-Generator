import {data,el,errorNotice,external,frame} from "./shared.js";

frame();
const $=id=>document.getElementById(id);
const collection=$("credit-collection"),search=$("credit-search"),list=$("credit-list"),more=$("credit-more");
let limit=48;
data("asset-attribution").then(records=>{
  function render(reset=false){
    if(reset)limit=48;
    const query=search.value.trim().toLowerCase();
    const visible=records.filter(row=>row.collection===collection.value&&
      [row.id,row.title,row.creator].join(" ").toLowerCase().includes(query));
    list.replaceChildren(...visible.slice(0,limit).map(row=>{
      const li=el("li");
      li.append(el("strong","",row.title),el("p","muted",[row.creator,row.id,row.provider].filter(Boolean).join(" · ")),
        external("Source",row.source)," · ",row.licenseUrl?external(row.license,row.licenseUrl):row.license);
      return li;
    }));
    $("credit-count").textContent=visible.length+" records";
    more.hidden=visible.length<=limit;
  }
  collection.addEventListener("change",()=>render(true));
  search.addEventListener("input",()=>render(true));
  more.addEventListener("click",()=>{limit+=48;render();});
  render();
}).catch(error=>errorNotice(list,error));
