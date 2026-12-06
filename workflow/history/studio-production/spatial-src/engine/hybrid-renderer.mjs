import * as THREE from "three";
import {OrbitControls} from "three/addons/controls/OrbitControls.js";
import {TransformControls} from "three/addons/controls/TransformControls.js";
import {defaultFinish,paintTiles} from "./collage-materials.mjs";
import {environmentColours,makePaintMaps,resolvePaint} from "./painterly.mjs";

const rad=Math.PI/180;
const hues={Point:"#738e80",Line:"#bfcdc3",Curve:"#648e7c",Plane:"#ebece0",Surface:"#a4bcb0",Volume:"#788f84",Bridge:"#e1e3d5"};
export const views=["Perspective","Orthographic","Top","Front","Side","Section"];

function warp(curvature) {
  const p=[],uv=[],indices=[],n=22;
  for(let i=0;i<=n;i++)for(let j=0;j<=6;j++){
    const u=i/n,v=j/6-.5;
    p.push(u-.5,Math.sin(u*Math.PI*1.35+v*.7)*(1.2+curvature)+v*.32, v+.27*curvature*Math.sin(u*Math.PI));
    uv.push(u,v+.5);
    if(i<n&&j<6){
      const k=i*7+j;
      indices.push(k,k+7,k+1,k+1,k+7,k+8);
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute("position",new THREE.Float32BufferAttribute(p,3));
  g.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function curved(curvature) {
  const path=new THREE.CatmullRomCurve3(Array.from({length:7},(_,i)=>{
    const t=i/6;
    return new THREE.Vector3(t-.5,Math.sin(t*Math.PI)*.09,Math.sin(t*Math.PI*1.33)*(.12+.85*curvature));
  }));
  return new THREE.TubeGeometry(path,34,.042,8,false);
}

function shape(element) {
  let geometry;
  if(element.kind==="Point") geometry=new THREE.SphereGeometry(.5,11,8);
  if(element.kind==="Curve") geometry=curved(element.curvature);
  if(element.kind==="Surface") geometry=warp(element.curvature);
  if(element.kind==="Volume"&&element.variant===1) geometry=new THREE.CylinderGeometry(.5,.5,1,5);
  if(element.kind==="Volume"&&element.variant===2) geometry=new THREE.CylinderGeometry(.46,.62,1,4);
  geometry??=new THREE.BoxGeometry(1,1,1);
  geometry.center();
  geometry.computeBoundingBox();
  const size=geometry.boundingBox.getSize(new THREE.Vector3());
  geometry.scale(1/size.x,1/size.y,1/size.z);
  return geometry;
}

export function createRenderer(viewport,{onSelect,onTransform,allowFirstPerson=false,onCamera}) {
  const renderer=new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.75));
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=THREE.PCFShadowMap;
  renderer.localClippingEnabled=true;
  renderer.domElement.setAttribute("aria-label","Interactive Three.js viewport");
  renderer.domElement.tabIndex=0;
  viewport.prepend(renderer.domElement);
  const scene=new THREE.Scene();
  scene.background=new THREE.Color("#e7eee7");
  const ambient=new THREE.HemisphereLight("#fffef4","#84978e",2.05);
  const light=new THREE.DirectionalLight("#fff8e7",2.6);
  light.position.set(-12,20,8);light.castShadow=true;
  Object.assign(light.shadow.camera,{left:-26,right:26,top:26,bottom:-26,near:.1,far:90});
  light.shadow.mapSize.set(1536,1536);
  light.shadow.normalBias=.018;
  scene.add(ambient,light);
  const floor=new THREE.Mesh(new THREE.PlaneGeometry(160,160),new THREE.MeshStandardMaterial({color:"#e1e8de",roughness:1}));
  floor.rotation.x=-Math.PI/2;floor.position.y=-.065;floor.receiveShadow=true;scene.add(floor);
  const grid=new THREE.GridHelper(72,72,"#869f90","#a9baae");
  grid.material.transparent=true;grid.material.opacity=.40;grid.material.depthWrite=false;grid.position.y=-.05;scene.add(grid);
  const axes=new THREE.AxesHelper(2.2);axes.visible=false;scene.add(axes);
  const ortho=new THREE.OrthographicCamera(-12,12,9,-9,.02,500);
  const perspective=new THREE.PerspectiveCamera(43,1,.02,500);
  const eye=allowFirstPerson?new THREE.PerspectiveCamera(62,1,.06,500):null;
  let camera=perspective, view="Perspective", model, group=new THREE.Group(), selected=null, pending=false;
  let controls=new OrbitControls(camera,renderer.domElement);
  const transform=new TransformControls(camera,renderer.domElement);
  transform.setSize(.79);
  scene.add(group,transform.getHelper());
  const section=new THREE.Plane(new THREE.Vector3(0,0,-1),.5);
  const materials=new Map(Object.entries(hues).map(([kind,color])=>[kind,new THREE.MeshStandardMaterial({
    color,roughness:.88,side:THREE.DoubleSide,clippingShadows:true})]));
  const painted=new Map();
  const fixed=new THREE.LineBasicMaterial({color:"#274c3e"});
  const ghost=new THREE.LineDashedMaterial({color:"#467c66",dashSize:.25,gapSize:.20,transparent:true,opacity:.75});
  const outline=new THREE.LineBasicMaterial({color:"#384f43",transparent:true,opacity:.38});
  const skeletonMaterial=new THREE.LineBasicMaterial({color:"#34446c"});
  const studyMaterials=new Map();
  const artisticMaterials=new Map();
  let artistic=null;
  const backdrop=new THREE.Color("#e7eee7");
  let backdropTexture=null;
  let guides=new THREE.Group(),skeleton=new THREE.Group();
  scene.add(guides,skeleton);
  const flecks=new THREE.BufferGeometry();
  const fleckPositions=[];
  for(let i=0;i<130;i++)fleckPositions.push(Math.sin(i*639.13)*25,.38+Math.abs(Math.sin(i*89.2))*12,Math.cos(i*721.7)*25);
  flecks.setAttribute("position",new THREE.Float32BufferAttribute(fleckPositions,3));
  const dust=new THREE.Points(flecks,new THREE.PointsMaterial({color:"#c6b991",size:.055,transparent:true,opacity:.0,depthWrite:false}));
  dust.visible=false;scene.add(dust);
  let display="original";
  let selectionOutline=null, meshes=new Map(), pointer, wire=false, mode="translate", size=16;
  let finish=defaultFinish.finish,brushStrength=defaultFinish.brushStrength;
  let orbitState=null;
  let atmosphere;
  const viewDirection=new THREE.Vector3(),viewUp=new THREE.Vector3();
  const fog=new THREE.FogExp2("#e7eee7",0);
  const coolSky=new THREE.Color("#b7c7d5"),warmSky=new THREE.Color("#efe7d4");
  const coolLight=new THREE.Color("#bacff4"),warmLight=new THREE.Color("#ffe2ab");
  const coolGround=new THREE.Color("#c5d0ce"),warmGround=new THREE.Color("#e5dfcd");

  function updateMaterial(entry){
    const {sample,material}=entry;
    material.map?.dispose();material.bumpMap?.dispose();
    material.map=material.bumpMap=null;
    material.color.setRGB(...sample.palette.map(value=>value/255),THREE.SRGBColorSpace);
    if(finish==="brushwork"&&brushStrength>0){
      const {albedo,height}=paintTiles(sample,brushStrength);
      material.map=new THREE.CanvasTexture(albedo);
      material.map.colorSpace=THREE.SRGBColorSpace;
      material.map.anisotropy=Math.min(renderer.capabilities.getMaxAnisotropy(),8);
      material.bumpMap=new THREE.CanvasTexture(height);
      material.bumpScale=brushStrength*.095;
      material.color.set(0xffffff);
    }
    material.needsUpdate=true;
  }

  function meshMaterial(element){
    if(display==="artistic"&&artistic){
      const override=artistic.overrides[element.id];
      const style=resolvePaint(element,override?.snapshot??artistic.treatment,override,artistic.sources,artistic.references);
      const key=JSON.stringify([style.base,style.surface,style.angle,style.intensity,style.scale,style.variation,style.pigment]);
      let cached=artisticMaterials.get(element.id);
      if(!cached){
        cached={material:new THREE.MeshStandardMaterial({side:THREE.DoubleSide,clippingShadows:true,
          clippingPlanes:view==="Section"?[section]:[]}),key:"",sample:null};
        artisticMaterials.set(element.id,cached);
      }
      const {material}=cached;
      if(cached.key!==key||cached.sample!==style.local){
        material.map?.dispose();material.bumpMap?.dispose();
        material.map=material.bumpMap=null;
        const maps=makePaintMaps(style,element.id);
        material.color.setRGB(...style.base.map(value=>value/255),THREE.SRGBColorSpace);
        if(maps){
          material.map=new THREE.CanvasTexture(maps.albedo);
          material.map.colorSpace=THREE.SRGBColorSpace;
          material.map.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
          material.bumpMap=new THREE.CanvasTexture(maps.height);
          material.bumpMap.anisotropy=material.map.anisotropy;
          material.color.set(0xffffff);
        }
        cached.key=key;cached.sample=style.local;
        material.needsUpdate=true;
      }
      material.bumpScale=.065*style.impasto*style.intensity*(style.along?.52:1);
      material.roughness=style.roughness;
      return material;
    }
    if(display!=="original"){
      const role=element.composition?.tier,code=element.source.layerId??"";
      const index=Array.from(code).reduce((sum,char)=>sum+char.charCodeAt(0),0)%6;
      const colour=display==="constructivist"?({primary:"#b63730",secondary:"#dfb743",accent:"#27354a"}[role]??"#e7ddc6"):
        display==="hierarchy"?({primary:"#33508b",secondary:"#698d91",accent:"#cb7548"}[role]??"#bdc7c9"):
        display==="source"?["#8d5145","#667b9d","#687948","#ad793f","#73618b","#498289"][index]:"#e8e5dc";
      if(!studyMaterials.has(colour))studyMaterials.set(colour,new THREE.MeshStandardMaterial({
        color:colour,side:THREE.DoubleSide,roughness:.83,clippingShadows:true,
        clippingPlanes:view==="Section"?[section]:[],
      }));
      return studyMaterials.get(colour);
    }
    return (finish==="neutral"?null:painted.get(element.source.layerId)?.material)
      ??materials.get(element.bridge?"Bridge":element.kind);
  }

  function setPaint(samples,nextFinish,nextStrength){
    const changed=nextFinish!==finish||nextStrength!==brushStrength;
    finish=nextFinish;brushStrength=nextStrength;
    for(const [id,entry] of painted){
      if(samples.get(id)===entry.sample) continue;
      entry.material.map?.dispose();entry.material.bumpMap?.dispose();entry.material.dispose();
      painted.delete(id);
    }
    for(const [id,sample] of samples){
      const existing=painted.get(id);
      if(existing){
        if(changed) updateMaterial(existing);
        continue;
      }
      const material=materials.get("Volume").clone();
      material.clippingPlanes=view==="Section"?[section]:[];
      const entry={material,sample};
      painted.set(id,entry);
      updateMaterial(entry);
    }
    for(const element of model?.elements??[]){
      const mesh=meshes.get(element.id);
      if(mesh) mesh.material=meshMaterial(element);
    }
    frame();
  }

  function frame(){
    if(pending) return;
    pending=true;
    requestAnimationFrame(()=>{
      pending=false;
      if(view!=="First person") controls.update();
      renderer.render(scene,camera);
      if(onCamera){
        camera.getWorldDirection(viewDirection);
        viewUp.set(0,1,0).applyQuaternion(camera.quaternion);
        onCamera({position:camera.position.toArray(),forward:viewDirection.toArray(),up:viewUp.toArray()});
      }
    });
  }

  function setAtmosphere(options){
    atmosphere=options;
    const {mist,lightLevel,warmth,roughness}=options;
    backdrop.copy(coolSky).lerp(warmSky,warmth);
    scene.background=backdrop;
    fog.color.copy(backdrop);
    fog.density=.085*mist**1.3;
    scene.fog=mist>0?fog:null;
    ambient.color.copy(coolLight).lerp(warmLight,Math.min(1,warmth*.75+.2));
    ambient.intensity=.85+lightLevel*1.50;
    light.color.copy(coolLight).lerp(warmLight,warmth);
    light.intensity=.45+lightLevel*2.68;
    floor.material.color.copy(coolGround).lerp(warmGround,warmth);
    for(const material of materials.values())material.roughness=roughness;
    for(const {material} of painted.values())material.roughness=roughness;
    dust.visible=false;
    if(display==="artistic"&&artistic){
      const {treatment}=artistic;
      const tone=artistic.environment;
      for(const [name,values] of [["horizon",tone.horizon],["floor",tone.floor],["top",tone.top]]){
        const colour=new THREE.Color().setRGB(...values.map(value=>value/255),THREE.SRGBColorSpace);
        if(name==="horizon")fog.color.copy(colour);
        if(name==="floor")floor.material.color.lerp(colour,.57);
        if(name==="top")ambient.color.lerp(colour,.43);
      }
      if(treatment.environment!=="studio")scene.background=backdropTexture;
      dust.visible=treatment.particles>0&&treatment.environment!=="studio";
      flecks.setDrawRange(0,Math.round(treatment.particles*130));
      dust.material.opacity=.23*treatment.background;
    }
    frame();
  }

  function setArtistic(treatment,sources,references,overrides){
    const previous=artistic;
    const unchanged=previous&&previous.sources===sources&&previous.treatment.environment===treatment.environment&&
      previous.treatment.background===treatment.background;
    const environment=unchanged?previous.environment:environmentColours(sources,treatment.background,treatment.environment);
    if(!unchanged){
      backdropTexture?.dispose();
      backdropTexture=new THREE.CanvasTexture(environment.canvas);backdropTexture.colorSpace=THREE.SRGBColorSpace;
    }
    artistic={treatment:{...treatment},sources,references,overrides,environment};
    refreshDisplay();
  }

  function refreshDisplay(){
    group.visible=display!=="skeleton";
    skeleton.visible=display==="skeleton";
    for(const element of model?.elements??[]){
      const mesh=meshes.get(element.id);
      if(!mesh)continue;
      mesh.material=meshMaterial(element);
      for(const child of mesh.children)if(child.material===outline)child.visible=display!=="artistic";
    }
    if(atmosphere)setAtmosphere(atmosphere);
    else frame();
  }

  function resize(){
    const w=viewport.clientWidth,h=viewport.clientHeight;
    if(!w||!h)return;
    const ratio=w/h,half=Math.max(size*.44,size*.52/ratio);
    Object.assign(ortho,{left:-half*ratio,right:half*ratio,top:half,bottom:-half});
    ortho.updateProjectionMatrix();
    perspective.aspect=ratio;
    perspective.updateProjectionMatrix();
    if(eye){eye.aspect=ratio;eye.updateProjectionMatrix();}
    renderer.setSize(w,h,false);
    frame();
  }

  function attach(id){
    if(selectionOutline){
      selectionOutline.removeFromParent();
      selectionOutline.geometry.dispose();
      selectionOutline=null;
    }
    selected=meshes.has(id)?id:null;
    const target=meshes.get(selected);
    transform.detach();
    if(target){
      selectionOutline=new THREE.LineSegments(new THREE.EdgesGeometry(target.geometry,28),fixed);
      target.add(selectionOutline);
      if(!target.userData.locked&&view!=="First person") transform.attach(target);
    }
    frame();
  }

  function setMode(value){mode=value;transform.setMode(value);frame();}

  function cameraView(name){
    view=name;
    const clip=name==="Section"?[section]:[];
    for(const mat of [...materials.values(),...studyMaterials.values(),...Array.from(painted.values(),entry=>entry.material),
      ...Array.from(artisticMaterials.values(),entry=>entry.material),fixed,outline,skeletonMaterial]){
      mat.clippingPlanes=clip;mat.needsUpdate=true;
    }
    const target=new THREE.Vector3(0,Math.min(3,(model?.summary.top??5)*.37),0);
    camera=name==="Perspective"?perspective:ortho;
    camera.zoom=1;
    if(name==="Top"){camera.position.set(0,size*2,.001);target.y=0;}
    else if(name==="Side") camera.position.set(size*2,target.y,0);
    else if(name==="Front"||name==="Section") camera.position.set(0,target.y,size*2);
    else camera.position.set(size*1.02,size*.79+target.y,size*1.12);
    controls.dispose();
    controls=new OrbitControls(camera,renderer.domElement);
    controls.enableDamping=true;controls.dampingFactor=.12;
    controls.enabled=true;controls.minZoom=.25;controls.maxZoom=6;
    controls.enableRotate=!["Top","Front","Side","Section"].includes(name);
    controls.target.copy(target);controls.addEventListener("change",frame);controls.update();
    transform.camera=camera;
    resize();
  }

  function setWalkPose({position,yaw,pitch}){
    eye.position.set(...position);
    eye.rotation.set(pitch,yaw,0,"YXZ");
    frame();
  }

  function enterWalk(pose){
    if(view==="First person") return;
    orbitState={view,position:camera.position.clone(),target:controls.target.clone(),zoom:camera.zoom};
    cameraView("Perspective");
    controls.enabled=false;
    view="First person";
    camera=eye;
    attach(null);
    setWalkPose(pose);
    resize();
  }

  function exitWalk(){
    if(!orbitState) return;
    const saved=orbitState;
    orbitState=null;
    cameraView(saved.view);
    camera.position.copy(saved.position);camera.zoom=saved.zoom;
    camera.updateProjectionMatrix();
    controls.target.copy(saved.target);
    controls.update();
    frame();
  }

  function drawVoid(zone) {
    if(zone.visual==="walkway"){
      const [x,,z]=zone.position,[w,,d]=zone.half;
      const corners=[[x-w,.045,z-d],[x-w,.045,z+d],[x+w,.045,z+d],[x+w,.045,z-d],[x-w,.045,z-d]];
      const route=new THREE.Line(new THREE.BufferGeometry().setFromPoints(corners.map(point=>new THREE.Vector3(...point))),ghost);
      route.computeLineDistances();guides.add(route);
      return;
    }
    const geo=new THREE.BoxGeometry(...zone.scale);
    const border=new THREE.EdgesGeometry(geo);
    geo.dispose();
    const line=new THREE.LineSegments(border,ghost);
    line.position.set(zone.position[0],zone.position[1]+zone.scale[1]/2,zone.position[2]);
    line.rotation.y=zone.rotation[1]*rad;
    line.computeLineDistances();guides.add(line);
  }

  function render(newModel,id,showVoid=true){
    guides.visible=showVoid;
    if(model===newModel){
      if(id!==selected)attach(id);
      refreshDisplay();
      return;
    }
    model=newModel;
    transform.detach();
    const previousMeshes=meshes;
    meshes=new Map();
    guides.traverse(node=>node.geometry?.dispose());
    skeleton.traverse(node=>node.geometry?.dispose());
    guides.clear();skeleton.clear();
    if(selectionOutline){selectionOutline.geometry.dispose();selectionOutline.removeFromParent();selectionOutline=null;}
    for(const element of model.elements){
      const shapeKey=JSON.stringify([element.kind,element.variant,element.curvature]);
      let mesh=previousMeshes.get(element.id);
      if(mesh?.userData.shapeKey===shapeKey){
        previousMeshes.delete(element.id);
        mesh.material=meshMaterial(element);
      }else{
        mesh=new THREE.Mesh(shape(element),meshMaterial(element));
        mesh.castShadow=true;mesh.receiveShadow=true;
        if(["Line","Plane","Volume"].includes(element.kind)){
          mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry,25),outline));
        }
        group.add(mesh);
      }
      mesh.position.set(...element.position);mesh.rotation.set(...element.rotation.map(n=>n*rad),"XYZ");
      mesh.scale.set(...element.scale);
      mesh.userData={id:element.id,locked:element.locked,shapeKey};
      meshes.set(element.id,mesh);
    }
    for(const mesh of previousMeshes.values()){
      mesh.removeFromParent();
      mesh.traverse(node=>node.geometry?.dispose());
    }
    if(model.spatialSkeleton){
      const nodes=new Map(model.spatialSkeleton.nodes.map(node=>[node.id,node.point]));
      const positions=model.spatialSkeleton.segments.filter(edge=>edge.status==="connected")
        .flatMap(edge=>[...nodes.get(edge.from),...nodes.get(edge.to)]);
      const geometry=new THREE.BufferGeometry().setAttribute("position",new THREE.Float32BufferAttribute(positions,3));
      skeleton.add(new THREE.LineSegments(geometry,skeletonMaterial));
    }
    for(const zone of model.voids)drawVoid(zone);
    for(const [key,{material}] of artisticMaterials){
      if(meshes.has(key))continue;
      material.map?.dispose();material.bumpMap?.dispose();material.dispose();artisticMaterials.delete(key);
    }
    refreshDisplay();
    attach(id);
  }

  transform.addEventListener("dragging-changed",event=>{controls.enabled=!event.value;frame();});
  transform.addEventListener("change",frame);
  transform.addEventListener("mouseUp",()=>{
    const m=transform.object;
    if(m) onTransform(m.userData.id,{position:m.position.toArray(),
      rotation:[m.rotation.x/rad,m.rotation.y/rad,m.rotation.z/rad],scale:m.scale.toArray().map(n=>Math.max(.03,Math.abs(n)))});
  });

  const picker=new THREE.Raycaster();
  renderer.domElement.addEventListener("pointerdown",event=>{
    pointer={x:event.clientX,y:event.clientY,blocked:!!transform.axis||event.button!==0};
  });
  renderer.domElement.addEventListener("pointerup",event=>{
    if(view==="First person") return;
    if(!pointer||pointer.blocked||Math.hypot(event.clientX-pointer.x,event.clientY-pointer.y)>5)return;
    if(transform.dragging||transform.axis)return;
    const box=renderer.domElement.getBoundingClientRect();
    picker.setFromCamera(new THREE.Vector2((event.clientX-box.left)/box.width*2-1,1-(event.clientY-box.top)/box.height*2),camera);
    const hit=picker.intersectObjects([...meshes.values()],false).find(result=>view!=="Section"||section.distanceToPoint(result.point)>=0);
    onSelect(hit?.object.userData.id??null);
  });

  function preview(candidate,span,showVoid) {
    const prev={model,view,selected,position:camera.position.clone(),target:controls.target.clone(),zoom:camera.zoom,size};
    size=span;
    render(candidate,null,showVoid);
    cameraView("Orthographic");
    renderer.render(scene,camera);
    const result=renderer.domElement.toDataURL("image/png");
    size=prev.size;
    render(prev.model,prev.selected,showVoid);
    cameraView(prev.view);
    camera.position.copy(prev.position);camera.zoom=prev.zoom;camera.updateProjectionMatrix();
    controls.target.copy(prev.target);controls.update();
    frame();
    return result;
  }
  new ResizeObserver(resize).observe(viewport);
  cameraView("Perspective");
  return {render,attach,preview,setView:cameraView,setMode,setPaint,setAtmosphere,setArtistic,enterWalk,exitWalk,setWalkPose,
    setDisplay(value){if(display!==value){display=value;refreshDisplay();}},
    fit(span){size=span;if(view==="First person") resize();else cameraView(view);},
    setSection(value){section.constant=value;frame();},
    setGrid(value){grid.visible=value;frame();},setAxes(value){axes.visible=value;frame();},
    setWire(value){
      wire=value;
      for(const mat of materials.values())mat.wireframe=wire;
      for(const {material} of painted.values())material.wireframe=wire;
      frame();
    },
    capture(){renderer.render(scene,camera);return renderer.domElement.toDataURL("image/png");},
  };
}
