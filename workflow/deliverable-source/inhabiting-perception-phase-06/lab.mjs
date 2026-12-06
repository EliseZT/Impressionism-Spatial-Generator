import * as THREE from "three";
import {OrbitControls} from "three/addons/controls/OrbitControls.js";
import {defaultState, generate, generators, numeric, ruleDefaults, sanitize} from "./grammar.mjs";
import studies from "./studies.mjs";

const byId = id => document.getElementById(id);
const state = sanitize({...defaultState,study:studies[0].id},studies);
const controls = new Map(), selectors = new Map(), checks = new Map();
const status = byId("status"), viewport = byId("viewport");
const parameterLabels = {
  height:"Height", curvature:"Curvature", density:"Density", thickness:"Thickness",
  repetition:"Repetition", rotation:"Rotation", openness:"Openness", complexity:"Complexity",
};
const ruleLabels = {
  align:["Alignment","Use the source axis and reduce stagger."],
  hierarchy:["Hierarchy","Concentrate height around a primary zone."],
  transition:["Transition","Vary height and field density along the passage."],
  passage:["Clear passage","Reserve a shared central ground-level void."],
  junctions:["Junctions","Add supports, portals or shared ties where applicable."],
};
const icons = {"Linear":"▥","Curvilinear":"⌒","Distributed":"▦","Hybrid":"◫"};
let activeView = "axon", gridVisible = true, pending = false, last, view;

function element(tag,text,attributes={}) {
  const node = document.createElement(tag);
  node.textContent = text;
  for (const [key,value] of Object.entries(attributes)) node.setAttribute(key,value);
  return node;
}

for (const [key,name,family] of generators) {
  const button = element("button","",{type:"button","aria-pressed":"false"});
  button.append(element("span",icons[family],{class:"type","aria-hidden":"true"}),document.createTextNode(name));
  button.addEventListener("click",()=>{state.generator=key;refresh();});
  byId("generators").append(button);
  selectors.set(key,button);
}

const studySelect = byId("study");
studySelect.append(element("option","Manual controls",{value:"manual"}));
for (const study of studies) studySelect.append(element("option",study.name,{value:study.id}));
studySelect.addEventListener("change",()=>{state.study=studySelect.value;refresh();});

for (const [key,label] of Object.entries(parameterLabels)) {
  const [min,max,step] = numeric[key];
  const row = element("div","",{class:"slider"});
  const input = element("input","",{id:"slider-"+key,type:"range",min,max,step});
  const output = element("output","",{for:input.id});
  row.append(element("label",label,{for:input.id}),input,output);
  input.addEventListener("input",()=>{
    state.params[key] = Number(input.value);
    output.value = displayParameter(key,state.params[key]);
    refresh();
  });
  byId("sliders").append(row);
  controls.set(key,[input,output]);
}

const seed = byId("seed");
seed.addEventListener("change",()=>{
  state.params.seed = sanitize({params:{seed:seed.valueAsNumber}},studies).params.seed;
  seed.value = state.params.seed;
  refresh();
});

for (const [key,[text,hint]] of Object.entries(ruleLabels)) {
  const label = element("label","",{class:"rule",title:hint});
  const input = element("input","",{type:"checkbox",id:"rule-"+key});
  label.append(input,document.createTextNode(text));
  input.addEventListener("change",()=>{state.rules[key]=input.checked;refresh();});
  byId("rules").append(label);
  checks.set(key,input);
}

function displayParameter(key,value) {
  if (key==="height" || key==="thickness") return value.toFixed(key==="height"?1:2)+" m";
  if (key==="rotation") return value+"°";
  if (["density","openness","curvature"].includes(key)) return Math.round(value*100)+"%";
  return String(value);
}

function syncControls() {
  for (const [key,[input,output]] of controls) {
    input.value = state.params[key];
    output.value = displayParameter(key,state.params[key]);
  }
  for (const [key,input] of checks) input.checked = state.rules[key];
  seed.value = state.params.seed;
  studySelect.value = state.study;
}

function refresh() {
  if (pending) return;
  pending = true;
  requestAnimationFrame(()=>{
    pending = false;
    const study = studies.find(item=>item.id===state.study);
    const [,name,family,description] = generators.find(item=>item[0]===state.generator);
    for (const [key,button] of selectors) button.setAttribute("aria-pressed",String(key===state.generator));
    byId("family").textContent = family;
    byId("scene-title").textContent = name;
    byId("description").textContent = description;
    byId("source").hidden = !study;
    if (study) {
      byId("study-title").textContent = study.name;
      byId("study-properties").textContent = "Phase 04 rank "+study.rank+" · Distance "+study.distance.toFixed(3);
      for (const kind of ["fragment","reference"]) {
        const image = byId(kind+"-image");
        image.src = study[kind+"Image"];
        image.alt = study[kind+"Title"];
        byId(kind+"-id").textContent = study[kind+"Id"];
      }
    }
    last = generate(state,study);
    byId("elements").textContent = last.items.length;
    byId("passage").textContent = state.rules.passage ? last.passageWidth.toFixed(1)+" m" : "Off";
    byId("heading").textContent = (last.heading*180/Math.PI).toFixed(1)+"°";
    byId("samples").textContent = last.sampledPoints || "–";
    if (view) view.rebuild(last);
  });
}

function stripGeometry(item) {
  const {points,width,depth,arch} = item;
  const vertices = [], triangles = [];
  for (let index=0;index<points.length;index++) {
    const point = new THREE.Vector3(...points[index]);
    const tangent = new THREE.Vector3(...points[Math.min(index+1,points.length-1)])
      .sub(new THREE.Vector3(...points[Math.max(index-1,0)])).normalize();
    const side = arch ? new THREE.Vector3(0,0,1) : new THREE.Vector3(-tangent.z,0,tangent.x).normalize();
    const rise = arch ? new THREE.Vector3(-tangent.y,tangent.x,0).normalize() : new THREE.Vector3(0,1,0);
    for (const [s,t] of [[-1,-1],[1,-1],[1,1],[-1,1]]) {
      const corner = point.clone().addScaledVector(side,s*width/2).addScaledVector(rise,t*depth/2);
      vertices.push(corner.x,corner.y,corner.z);
    }
    if (index > 0) {
      for (let edge=0;edge<4;edge++) {
        const j = (index-1)*4+edge, k = (index-1)*4+(edge+1)%4;
        triangles.push(j,j+4,k,k,j+4,k+4);
      }
    }
  }
  const end = (points.length-1)*4;
  triangles.push(0,1,2,0,2,3,end,end+2,end+1,end,end+3,end+2);
  const shape = new THREE.BufferGeometry();
  shape.setAttribute("position",new THREE.Float32BufferAttribute(vertices,3));
  shape.setIndex(triangles);
  shape.computeVertexNormals();
  return shape;
}

function createView() {
  const renderer = new THREE.WebGLRenderer({antialias:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.setAttribute("aria-label","Three.js geometry preview");
  renderer.domElement.tabIndex = 0;
  viewport.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#e5ebe4");
  scene.fog = new THREE.Fog("#e5ebe4",38,84);
  const ortho = new THREE.OrthographicCamera(-12,12,9,-9,.05,150);
  const perspective = new THREE.PerspectiveCamera(59,1,.06,150);
  let camera = ortho, orbit, guide, eyeHeading;
  let renderRequested = false;
  let geometry = new THREE.Group();
  scene.add(geometry);
  scene.add(new THREE.HemisphereLight("#fffef5","#81928b",2.1));
  const light = new THREE.DirectionalLight("#fff6dd",2.5);
  light.position.set(-14,22,7);
  light.castShadow = true;
  light.shadow.mapSize.set(1536,1536);
  Object.assign(light.shadow.camera,{left:-19,right:19,top:19,bottom:-19,near:1,far:65});
  light.shadow.normalBias = .035;
  light.shadow.bias = -.00015;
  scene.add(light);

  const base = new THREE.Mesh(new THREE.PlaneGeometry(150,150),
    new THREE.MeshStandardMaterial({color:"#dbe1d9",roughness:1}));
  base.rotation.x = -Math.PI/2;
  base.position.y = -.035;
  base.receiveShadow = true;
  scene.add(base);
  const grid = new THREE.GridHelper(48,48,"#81978c","#a6b7ae");
  grid.position.y = -.02;
  grid.material.transparent = true;
  grid.material.opacity = .43;
  grid.material.depthWrite = false;
  scene.add(grid);

  const materials = Object.fromEntries([
    ["primary","#faf9ee"],["secondary","#e9ede6"],["field","#d3ded5"],
  ].map(([role,color])=>[role,new THREE.MeshStandardMaterial({color,roughness:.84,side:THREE.DoubleSide})]));
  const lines = new THREE.LineBasicMaterial({color:"#567068",transparent:true,opacity:.32});
  const guideMaterial = new THREE.LineDashedMaterial({color:"#577e70",dashSize:.28,gapSize:.15});

  function requestFrame() {
    if (renderRequested) return;
    renderRequested = true;
    requestAnimationFrame(()=>{
      renderRequested = false;
      orbit.update();
      renderer.render(scene,camera);
    });
  }

  function resize() {
    const width = viewport.clientWidth, height = viewport.clientHeight;
    if (!width || !height) return;
    const ratio = width/height;
    const half = Math.max(8.9,11.8/ratio);
    Object.assign(ortho,{left:-half*ratio,right:half*ratio,top:half,bottom:-half});
    ortho.updateProjectionMatrix();
    perspective.aspect = ratio;
    perspective.updateProjectionMatrix();
    renderer.setSize(width,height,false);
    requestFrame();
  }

  function setView(name,model=last) {
    orbit?.dispose();
    camera = name==="eye" ? perspective : ortho;
    camera.zoom = 1;
    camera.up.set(0,1,0);
    const target = new THREE.Vector3(0,1.1,0);
    if (name==="plan") {
      camera.position.set(0,25,.01);
      target.set(0,0,0);
    } else if (name==="eye") {
      const heading = model?.heading ?? 0;
      eyeHeading = heading;
      camera.position.set(10.6*Math.sin(heading),1.65,10.6*Math.cos(heading));
      target.set(0,1.4,0);
    } else camera.position.set(18,14,19);
    orbit = new OrbitControls(camera,renderer.domElement);
    orbit.target.copy(target);
    orbit.enableDamping = true;
    orbit.dampingFactor = .11;
    orbit.minZoom = .55;
    orbit.maxZoom = 3.4;
    orbit.maxPolarAngle = Math.PI*.495;
    orbit.minDistance = 2.5;
    orbit.maxDistance = 55;
    orbit.addEventListener("change",requestFrame);
    orbit.update();
    resize();
  }

  function rebuild(model) {
    geometry.traverse(node=>node.geometry?.dispose());
    scene.remove(geometry);
    geometry = new THREE.Group();
    geometry.rotation.y = model.heading;
    if (model.passageWidth > 0) {
      const half = model.passageWidth/2;
      const points = [[-half,.012,-7.7],[-half,.012,7.7],[half,.012,7.7],[half,.012,-7.7],[-half,.012,-7.7]]
        .map(point=>new THREE.Vector3(...point));
      guide = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points),guideMaterial);
      guide.computeLineDistances();
      guide.visible = grid.visible;
      geometry.add(guide);
    } else guide = undefined;
    for (const entry of model.items) {
      const form = entry.kind==="strip" ? stripGeometry(entry)
        : entry.kind==="box" ? new THREE.BoxGeometry(entry.w,entry.h,entry.d)
        : new THREE.CylinderGeometry(entry.radius,entry.radius,entry.h,entry.sides);
      const mesh = new THREE.Mesh(form,materials[entry.role]);
      if (entry.kind!=="strip") mesh.position.set(entry.x,entry.y,entry.z);
      mesh.rotation.y = entry.angle ?? 0;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (entry.kind==="box") mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(form),lines));
      geometry.add(mesh);
    }
    scene.add(geometry);
    if (activeView==="eye" && model.heading!==eyeHeading) setView(activeView,model);
    requestFrame();
  }

  new ResizeObserver(resize).observe(viewport);
  setView("axon");
  return {
    rebuild,setView,
    setGrid(show){grid.visible=show;if (guide) guide.visible=show;requestFrame();},
    snapshot(){renderer.render(scene,camera);return renderer.domElement.toDataURL("image/png");},
  };
}

try {
  view = createView();
} catch (error) {
  const notice = byId("webgl-error");
  notice.hidden = false;
  notice.textContent = "WebGL could not start. Open the lab in a browser with WebGL 2 enabled.";
  byId("snapshot").disabled = true;
  console.error(error);
}

function download(name,url) {
  const link = element("a","",{download:name,href:url});
  document.body.append(link);
  link.click();
  link.remove();
}

for (const button of byId("views").querySelectorAll("button")) {
  button.addEventListener("click",()=>{
    activeView = button.dataset.view;
    for (const item of byId("views").querySelectorAll("button")) {
      item.classList.toggle("active",item===button);
      item.setAttribute("aria-pressed",String(item===button));
    }
    view?.setView(activeView);
  });
}

byId("grid").addEventListener("click",()=>{
  gridVisible = !gridVisible;
  byId("grid").setAttribute("aria-pressed",String(gridVisible));
  byId("grid").textContent = gridVisible ? "Grid on" : "Grid off";
  view?.setGrid(gridVisible);
});
byId("snapshot").addEventListener("click",()=>{
  if (view) download(state.generator+"-"+activeView+".png",view.snapshot());
});
byId("reset").addEventListener("click",()=>{
  state.params = {...defaultState.params};
  state.rules = {...ruleDefaults};
  syncControls();
  refresh();
  status.textContent = "Parameters and rules reset.";
});
byId("save").addEventListener("click",()=>{
  const study = studies.find(item=>item.id===state.study);
  const {items, ...resolved} = generate(state,study);
  const payload = {schema:"spatial-grammar-lab/v1",...state,view:activeView,grid:gridVisible,derived:resolved};
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:"application/json"}));
  download(state.generator+"-settings.json",url);
  setTimeout(()=>URL.revokeObjectURL(url),1000);
});
byId("import").addEventListener("click",()=>byId("load").click());
byId("load").addEventListener("change",async event=>{
  const file = event.target.files[0];
  if (!file) return;
  try {
    if (file.size > 65536) throw new Error("Settings files must be smaller than 64 KiB.");
    const imported = JSON.parse(await file.text());
    if (imported?.schema !== "spatial-grammar-lab/v1") throw new Error("Choose a Spatial Grammar Lab settings file.");
    Object.assign(state,sanitize(imported,studies));
    const nextView = ["axon","plan","eye"].includes(imported.view)?imported.view:"axon";
    byId("views").querySelector('[data-view="'+nextView+'"]').click();
    if (typeof imported.grid==="boolean" && imported.grid!==gridVisible) byId("grid").click();
    syncControls();
    refresh();
    status.textContent = "Settings imported.";
  } catch(error) {
    status.textContent = String(error.message);
  } finally {
    event.target.value = "";
  }
});

syncControls();
refresh();
