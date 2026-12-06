import {api,createFragmentEditor,makeButton} from "./fragment-editor.js";
import {el,image,label} from "./shared.js";

const $=id=>document.getElementById(id);
const roles=["","background","midground","foreground","primary focal point","secondary focal point","connector","portal","atmospheric fragment"];
const semanticOrigin="Existing semantic dataset";
const key="studio-draft-v1";
const originTag=row=>row.origin==="catalogue"?"Indexed original painting":row.origin==="manual"?"Manual extraction":row.origin==="codex"?"Codex import":"AI extraction";
const setOptions=(select,options,caption)=>{
  const value=select.value;
  select.replaceChildren(new Option(caption,""),...options.map(([id,text])=>new Option(text,id)));
  select.value=[...select.options].some(o=>o.value===value)?value:"";
};
const lookupText=rows=>rows.filter(Boolean).join(" ").toLowerCase();

export function attachFoundation(studio) {
  const library=$("library-list"),category=$("studio-category"),search=$("studio-search"),status=$("project-status");
  const method=$("asset-method"),source=$("asset-source"),sort=$("asset-sort"),openDialog=$("project-dialog");
  const list=$("project-list"), tabs=[...document.querySelectorAll("[data-library]")];
  const selectionFlags=["visible","locked","role","group"];
  const base={name:"Untitled collage",creationMethod:"manual",id:null,revision:null};
  let originals=new Map(),custom=new Map(),paintingTags=new Map(),tab="semantic",sourceFilter="",active={...base};
  let initialized=false,busy=false,replacing=false,draftKey,scheduled,draftWrite=Promise.resolve(),spaceChange;
  let undo=[],redo=[],previous=null,dirty=false;
  const pageSize=48;
  let visibleLimit=pageSize,lastLibraryKey="";
  const report=studio.report;
  const fail=error=>report(error.message);
  const run=fn=>async()=>{try{await fn();}catch(error){fail(error);}};
  const changeStatus=text=>{status.textContent=text;};
  for(const id of ["fragment-role","selected-role"]){
    $(id).replaceChildren(...roles.map(role=>new Option(role?label(role):"Automatic",role)));
  }

  const editor=createFragmentEditor({
    async saved(row,add){
      register(row);setTab(row.origin==="manual"?"manual":"ai");
      if(add)await use(row,row.spatialRole==="background");
    },report,
  });
  function register(row) {
    custom.set(row.id,row);studio.register(row);
    if(initialized)renderLibrary();
  }
  function setTab(next,painting="") {
    tab=next;sourceFilter=painting;search.value="";category.value="";method.value="";source.value=painting;
    renderLibrary();
  }
  async function preview(paintingId,asset) {
    const dialog=$("painting-dialog");
    const row=asset??await api("paintings/"+paintingId);
    const target=$("painting-preview");
    $("painting-preview-title").textContent=row.name??row.title;
    target.alt=row.name??row.title;target.src=asset?"/"+asset.asset:row.original;
    await target.decode();
    dialog.showModal();
  }
  $("painting-preview-close").onclick=()=>$("painting-dialog").close();
  async function use(row,isBackground=false) {
    if(replacing&&studio.selected()){
      await studio.replace(row);replacing=false;$("asset-replace-status").hidden=true;
    }else await studio.add(row,isBackground);
    report("Added "+(row.name??row.title)+".");
  }
  const libraryBtn=(text,action)=>makeButton(text,run(action));
  function card(row,actions,thumbnail,tags) {
    const item=el("article","asset-card"),heading=el("div","asset-card-heading"),text=el("div");
    text.append(el("strong","",row.name??row.title),
      el("div","studio-meta",[row.artist,row.id].filter(Boolean).join(" · ")),
      el("div","studio-meta",tags.map(label).join(", ")));
    heading.append(image(thumbnail,""),text);
    const tools=el("div","asset-actions");tools.append(...actions);
    item.append(heading,tools);return item;
  }
  function edit(row,start=true) {
    return editor.open(row.painting_id,row.origin?{record:row}:
      {semanticId:start&&row.kind==="semantic"?row.id:null});
  }
  function renderLibrary() {
    if(!initialized)return;
    for(const button of tabs)button.setAttribute("aria-pressed",String(button.dataset.library===tab));
    const customTab=tab==="manual"||tab==="ai";
    $("asset-filters").hidden=!customTab;
    const pool=tab==="original"?[...originals.values()]:
      tab==="semantic"?studio.semantic():
      [...custom.values()].filter(r=>!r.archived&&(r.origin==="manual")===(tab==="manual"));
    const tags=row=>tab==="original"?[...new Set([row.category,...(paintingTags.get(row.id)??[])])]:
      row.tags??[row.category];
    const tagList=[...new Set(pool.flatMap(tags))].filter(Boolean).sort();
    setOptions(category,tagList.map(t=>[t,label(t)]),"All categories");
    if(customTab){
      const methods=[...new Set(pool.map(r=>r.cuttingMethod))].sort();
      setOptions(method,methods.map(m=>[m,label(m)]),"All methods");
      const painters=[...new Set(pool.map(r=>r.painting_id))].sort();
      setOptions(source,painters.map(id=>[id,originals.get(id)?.title??id]),"All paintings");
      source.value=sourceFilter;
    }
    const query=search.value.trim().toLowerCase();
    const key=JSON.stringify([tab,query,sourceFilter,method.value,category.value,sort.value]);
    if(key!==lastLibraryKey){visibleLimit=pageSize;lastLibraryKey=key;}
    const matches=pool.filter(r=>(!category.value||tags(r).includes(category.value))&&
      (!query||lookupText([r.title,r.artist,r.id,r.name,...tags(r)]).includes(query))&&
      (!(customTab&&method.value)||r.cuttingMethod===method.value)&&(!sourceFilter||r.painting_id===sourceFilter));
    if(customTab)matches.sort((a,b)=>(sort.value==="new"?-1:1)*a.created.localeCompare(b.created));
    $("library-count").textContent=matches.length+" "+(tab==="original"?"paintings":"fragments");
    const items=document.createDocumentFragment(),shown=matches.slice(0,visibleLimit);
    if(tab==="semantic"){
      for(const row of shown){
        const item=el("div","semantic-card");
        const button=el("button","library-item");
        button.type="button";button.dataset.fragment=row.id;button.draggable=true;
        button.setAttribute("aria-label","Add "+label(row.category)+" fragment "+row.id);
        button.title=row.id+" · "+row.title;button.append(image(row.asset,""),el("span","",label(row.category)));
        button.onclick=run(()=>use(row));
        button.ondragstart=event=>{event.dataTransfer.setData("application/x-studio-fragment",row.id);event.dataTransfer.effectAllowed="copy";};
        const cut=makeButton("Edit source",run(()=>edit(row)));
        cut.className="asset-source-link";cut.title="Edit source for "+row.id;
        item.append(button,cut);items.append(item);
      }
    }else for(const row of shown){
      if(tab==="original"){
        items.append(card(row,[
          libraryBtn("Preview",()=>preview(row.id)),
          libraryBtn("Cut fragment",()=>editor.open(row.id)),
          libraryBtn("Add background",async()=>{
            const asset=await api("assets/catalogue_"+row.id);
            studio.register(asset);
            await use(asset,true);
          }),
          libraryBtn("Semantic cuts",()=>setTab("semantic",row.id)),
          libraryBtn("Custom cuts",()=>setTab("manual",row.id)),
          libraryBtn("AI cuts",()=>setTab("ai",row.id)),
        ],row.asset,tags(row)));
      }else items.append(card(row,[
        libraryBtn("Add",()=>use(row)),
        libraryBtn("Preview",()=>preview(row.painting_id,row)),
        libraryBtn("Edit mask",()=>edit(row)),
        libraryBtn("Rename",async()=>{
          const title=window.prompt("Fragment name",row.name);
          if(title?.trim())register(await api("assets/"+row.id,"PATCH",{name:title}));
        }),
        libraryBtn("Duplicate",async()=>{
          register(await api("assets","POST",{schema:"studio.fragment/v1",paintingId:row.painting_id,
            name:row.name+" copy",tags:row.tags,origin:row.origin,cuttingMethod:row.cuttingMethod,
            recipe:row.recipe,parentId:row.id,spatialRole:row.spatialRole}));
        }),
        libraryBtn("Archive",async()=>{
          if(window.confirm("Archive this fragment? Existing projects will retain it."))
            register(await api("assets/"+row.id,"PATCH",{archived:true}));
        }),
      ],row.thumbnail,tags(row)));
    }
    if(shown.length<matches.length){
      const more=makeButton("Show more ("+(matches.length-shown.length)+")",()=>{
        const y=library.scrollTop;visibleLimit+=pageSize;renderLibrary();library.scrollTop=y;
      });
      more.classList.add("library-more");items.append(more);
    }
    if(!matches.length)items.append(el("p","studio-meta","No matching items."));
    if(sourceFilter){
      const reset=makeButton("Show all sources",()=>{sourceFilter="";renderLibrary();});
      reset.className="asset-source-link";items.prepend(reset);
    }
    library.replaceChildren(items);
  }

  const projectBody=(name=active.name)=>{
    const {collage,preview,spatial}=studio.snapshot();
    return {schema:"studio.project/v1",name,collage,preview,spatial,creationMethod:active.creationMethod,
      projectId:active.id,projectRevision:active.revision,revision:active.revision};
  };
  function setProject(row, message) {
    active={name:row.name,id:row.id,revision:row.revision,creationMethod:row.creationMethod};
    $("project-name").textContent=active.name;
    changeStatus(message);
  }
  function scheduleDraft() {
    if(!initialized||busy||!draftKey)return;
    clearTimeout(scheduled);
    scheduled=setTimeout(()=>{
      scheduled=null;
      const body=projectBody();
      draftWrite=draftWrite.catch(()=>{}).then(()=>api("drafts/"+draftKey,"PUT",body)).then(()=>{
        if(!scheduled&&dirty)changeStatus("Draft saved");
      }).catch(error=>changeStatus("Draft save failed · "+error.message));
    },520);
  }
  function historyButtons() {
    $("project-undo").disabled=!undo.length;
    $("project-redo").disabled=!redo.length;
  }
  function snapshotSignature(collage) {return JSON.stringify([collage.canvas,collage.layers]);}
  function changed() {
    if(!initialized||busy)return;
    const next=studio.collage();
    if(!previous||snapshotSignature(next)!==snapshotSignature(previous)){
      if(previous)undo.push(previous);
      if(undo.length>40)undo.shift();
      previous=next;redo=[];historyButtons();
    }
    dirty=true;changeStatus("Unsaved changes");scheduleDraft();
  }
  async function save(asNew=false) {
    if(busy)return;
    const newName=asNew||!active.id?window.prompt("Project name",active.name):active.name;
    if(!newName?.trim())return;
    busy=true;clearTimeout(scheduled);scheduled=null;changeStatus("Saving…");
    try{
      const body=projectBody(newName);
      const row=await api(asNew||!active.id?"projects":"projects/"+active.id,asNew||!active.id?"POST":"PUT",body);
      dirty=false;setProject(row,"Saved");
      if(draftKey)await draftWrite.catch(()=>{}).then(()=>api("drafts/"+draftKey,"PUT",projectBody()));
    }catch(error){dirty=true;changeStatus("Save failed · "+error.message);throw error;}
    finally{busy=false;}
  }
  const sameRev=(project,draft)=>project.revision===draft.projectRevision;
  async function open(row,label="Saved") {
    busy=true;
    try{
      await studio.restore(row.collage,row.spatial);
      setProject(row,label);
      previous=studio.collage();undo=[];redo=[];dirty=label!=="Saved";historyButtons();
      openDialog.close();
    }finally{busy=false;}
    scheduleDraft();
  }
  function allowSwitch() {
    return !dirty||window.confirm("Leave the current unsaved changes? Save the project first to keep them.");
  }
  async function jump(id) {
    if(allowSwitch())await open(await api("projects/"+id));
  }
  async function projectList() {
    const rows=await api("projects");
    list.replaceChildren();
    if(!rows.length)list.append(el("p","studio-meta","No saved projects."));
    for(const row of rows){
      const item=el("article","project-row"),detail=el("div"),tools=el("div","asset-actions");
      const img=el("img");img.alt="";if(row.preview)img.src=row.preview;
      detail.append(el("strong","",row.name),el("p","studio-meta",
        row.layers+" layers · "+row.creationMethod+" · "+new Date(row.modified).toLocaleString("en-GB")),tools);
      tools.append(libraryBtn("Open",()=>jump(row.id)),
        libraryBtn("Rename",async()=>{
          const value=window.prompt("Project name",row.name);
          if(!value?.trim())return;
          const renamed=await api("projects/"+row.id,"PATCH",{name:value});
          if(active.id===row.id)setProject(renamed,dirty?"Unsaved changes":"Saved");
          await projectList();
        }),
        libraryBtn("Duplicate",async()=>{
          const record=await api("projects/"+row.id);
          await api("projects","POST",{...record,name:record.name+" copy"});
          await projectList();
        }),
        libraryBtn("Archive",async()=>{
          if(!window.confirm("Archive this project? Fragments remain in the library."))return;
          await api("projects/"+row.id,"PATCH",{archived:true});
          if(active.id===row.id){active={...active,id:null,revision:null};dirty=true;changeStatus("Archived · Save As to keep editing");scheduleDraft();}
          await projectList();
        }));
      item.append(img,detail);list.append(item);
    }
  }
  async function history(from,to) {
    if(!from.length||busy)return;
    const next=from.at(-1),current=studio.snapshot();
    busy=true;
    try{
      await studio.restore(next,current.spatial);
      from.pop();to.push(current.collage);previous=studio.collage();dirty=true;changeStatus("Unsaved changes");
    }finally{busy=false;}
    historyButtons();scheduleDraft();
  }
  function selected() {
    const entry=studio.selected();
    if(!entry)return;
    const row=entry.fragment;
    $("selected-provenance").textContent=[row.title,row.artist,row.origin?originTag(row):semanticOrigin,
      row.cuttingMethod??row.kind,...(row.tags??[row.category]).map(label)].filter(Boolean).join(" · ");
    $("selected-recommend").disabled=!row.origin||row.origin==="catalogue";
    for(const attr of selectionFlags) {
      const control=$("selected-"+attr);
      if(control.type==="checkbox")control.checked=entry[attr];
      else control.value=entry[attr]??"";
    }
  }

  tabs.forEach(button=>button.onclick=()=>setTab(button.dataset.library));
  search.oninput=renderLibrary;
  for(const control of [category,method,sort])control.onchange=renderLibrary;
  source.onchange=()=>{sourceFilter=source.value;renderLibrary();};
  $("project-save").onclick=run(()=>save());
  $("project-save-as").onclick=run(()=>save(true));
  $("project-new").onclick=run(async()=>{
    if(allowSwitch())await open({...base,collage:studio.empty(),spatial:null},"Unsaved changes");
  });
  $("project-open").onclick=run(async()=>{await projectList();openDialog.showModal();});
  $("project-close").onclick=()=>openDialog.close();
  $("project-undo").onclick=run(()=>history(undo,redo));
  $("project-redo").onclick=run(()=>history(redo,undo));
  $("project-export").onclick=()=>studio.download(projectBody(),"studio-project.json");
  $("project-import").onclick=()=>$("project-file").click();
  $("project-file").onchange=run(async()=>{
    const input=$("project-file"),file=input.files[0];
    input.value="";
    if(!file||!allowSwitch())return;
    if(file.size>8*1024*1024)throw new Error("Choose a JSON file under 8 MB.");
    const pack=JSON.parse(await file.text());
    const body=pack.schema==="studio.project/v1"?pack:pack.schema==="inhabiting-perception.collage/v1"?
      {...base,schema:"studio.project/v1",name:"Imported collage",collage:pack}:null;
    if(!body)throw new Error("Choose a Studio project or collage JSON export.");
    await open(await api("projects","POST",body));
  });
  for(const attr of selectionFlags)$("selected-"+attr).onchange=()=>{
    const control=$("selected-"+attr);
    studio.setSelection(attr,control.type==="checkbox"?control.checked:control.value);
  };
  $("selected-mask").onclick=run(()=>edit(studio.selected().fragment));
  $("selected-original").onclick=run(()=>editor.open(studio.selected().fragment.painting_id));
  $("selected-copy").onclick=run(()=>edit(studio.selected().fragment));
  $("selected-replace").onclick=()=>{
    replacing=!replacing;
    $("asset-replace-status").hidden=!replacing;
    $("asset-replace-status").textContent=replacing?"Choose an asset in the library to replace this layer.":"";
  };
  $("selected-recommend").onclick=run(async()=>{
    const id=studio.selected().fragment.id;
    report("Recalculating recommendations…");
    register(await api("assets/"+id+"/recommendations","POST",{}));report("Recommendations updated.");
  });
  const artboard=$("artboard");
  artboard.addEventListener("dragover",event=>{
    if(event.dataTransfer.types.includes("application/x-studio-fragment"))event.preventDefault();
  });
  artboard.addEventListener("drop",event=>{
    const id=event.dataTransfer.getData("application/x-studio-fragment");
    const row=studio.find(id);
    if(row){event.preventDefault();run(()=>studio.add(row,false,event))();}
  });
  const spatialPanel=$("spatial-studio");
  for(const type of ["input","change","click"])spatialPanel.addEventListener(type,()=>{
    clearTimeout(spaceChange);spaceChange=setTimeout(()=>{if(initialized&&!busy){dirty=true;scheduleDraft();}},160);
  });
  window.addEventListener("pagehide",()=>{
    if(!initialized||busy||!draftKey||!dirty)return;
    try{
      const {collage,spatial}=studio.snapshot(false);
      const body={schema:"studio.project/v1",name:active.name,creationMethod:active.creationMethod,collage,spatial,
        projectId:active.id,projectRevision:active.revision};
      const json=JSON.stringify(body);
      if(json.length<56000)fetch("/api/drafts/"+draftKey,{method:"PUT",keepalive:true,
        headers:{"Content-Type":"application/json"},body:json}).catch(()=>{});
    }catch{}
  });
  return {
    changed,renderLibrary,selected,
    async ready(paintings) {
      originals=new Map(paintings.map(row=>[row.id,row]));
      for(const row of studio.semantic()){
        if(!paintingTags.has(row.painting_id))paintingTags.set(row.painting_id,new Set());
        paintingTags.get(row.painting_id).add(row.category);
      }
      for(const row of await api("assets"))register(row);
      let recovery;
      try{
        draftKey=localStorage.getItem(key);
        if(!draftKey){draftKey=crypto.randomUUID();localStorage.setItem(key,draftKey);}
        const response=await fetch("/api/drafts/"+draftKey);
        if(response.ok)recovery=await response.json();
      }catch{}
      const requested=new URLSearchParams(location.search).get("project");
      if(requested)await open(await api("projects/"+encodeURIComponent(requested)));
      else if(recovery){
        const latest=recovery.projectId?await api("projects/"+recovery.projectId).catch(()=>null):null;
        if(latest&&sameRev(latest,recovery)){
          const altered=snapshotSignature(latest.collage)!==snapshotSignature(recovery.collage)||
            JSON.stringify(latest.spatial??null)!==JSON.stringify(recovery.spatial??null);
          await open({...recovery,id:latest.id,revision:latest.revision},altered?"Draft recovered":"Saved");
        }else await open({...recovery,id:null,revision:null},"Draft recovered");
      }else changeStatus("Unsaved project");
      previous=studio.collage();
      initialized=true;historyButtons();renderLibrary();selected();
    },
  };
}
