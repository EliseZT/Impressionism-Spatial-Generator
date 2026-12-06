import * as THREE from "three";
import {constants} from "../outputs/inhabiting-perception-phase-07/composition.mjs";

const renderer = new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
renderer.setPixelRatio(1);
renderer.setSize(...constants.viewport);
renderer.shadowMap.enabled=true;
renderer.shadowMap.type=THREE.PCFShadowMap;
renderer.outputColorSpace=THREE.SRGBColorSpace;
document.body.append(renderer.domElement);
const scene=new THREE.Scene();
scene.background=new THREE.Color(constants.background);
const {hemisphere,directional}=constants.lighting;
scene.add(new THREE.HemisphereLight(hemisphere.sky,hemisphere.ground,hemisphere.intensity));
const light=new THREE.DirectionalLight(directional.color,directional.intensity);
light.position.set(...directional.position);
light.castShadow=true;
light.shadow.mapSize.set(directional.shadowMapSize,directional.shadowMapSize);
Object.assign(light.shadow.camera,{left:-16,right:16,top:16,bottom:-16,near:1,far:50});
light.shadow.normalBias=.027;
light.shadow.bias=-.00014;
scene.add(light);

const ground=new THREE.Mesh(new THREE.PlaneGeometry(100,100),
  new THREE.MeshStandardMaterial({color:constants.background,roughness:1}));
ground.rotation.x=-Math.PI/2;
ground.position.y=-.32;
ground.receiveShadow=true;
scene.add(ground);
const floor=new THREE.Mesh(new THREE.BoxGeometry(constants.siteWidth,constants.platform.thickness,constants.siteDepth),
  new THREE.MeshStandardMaterial({color:constants.platform.color,roughness:1}));
floor.position.y=-.145;
floor.receiveShadow=true;
floor.castShadow=true;
scene.add(floor);
const edge=new THREE.LineBasicMaterial({color:0x5a5a57,transparent:true,opacity:.21});
floor.add(new THREE.LineSegments(new THREE.EdgesGeometry(floor.geometry),edge));
const outlines=new THREE.LineBasicMaterial({color:0x91918d,transparent:true,opacity:.17});
const grid=[];
for(let x=-8;x<=8;x+=constants.platform.gridSpacing) grid.push(x,.001,-7.5,x,.001,7.5);
for(let z=-7;z<=7;z+=constants.platform.gridSpacing) grid.push(-9,.001,z,9,.001,z);
const gridGeometry=new THREE.BufferGeometry().setAttribute("position",new THREE.Float32BufferAttribute(grid,3));
scene.add(new THREE.LineSegments(gridGeometry,outlines));
const material=new THREE.MeshStandardMaterial({...constants.material,side:THREE.DoubleSide});
let group;

function ribbon(item,repeat) {
  const positions=[], indices=[], uvs=[];
  let distance=0;
  for (let i=0;i<item.points.length;i++) {
    const [x,y,z]=item.points[i];
    if(i>0) {
      const prev=item.points[i-1];
      distance+=Math.hypot(x-prev[0],y-prev[1],z-prev[2]);
    }
    const a=item.points[Math.max(0,i-1)], b=item.points[Math.min(item.points.length-1,i+1)];
    const length=Math.hypot(b[0]-a[0],b[2]-a[2]);
    const u=-(b[2]-a[2])/length*item.width/2;
    const v=(b[0]-a[0])/length*item.width/2;
    for (const [direction,top] of [[-1,-1],[1,-1],[1,1],[-1,1]]) {
      positions.push(x+direction*u,y+top*item.thickness/2,z+direction*v);
      if(repeat) uvs.push(distance/repeat,((direction+1)*item.width/2+(top<0?item.thickness:0))/repeat);
    }
    if (i>0) for (let side=0;side<4;side++) {
      const j=(i-1)*4+side,k=(i-1)*4+(side+1)%4;
      indices.push(j,j+4,k,k,j+4,k+4);
    }
  }
  const end=(item.points.length-1)*4;
  indices.push(0,1,2,0,2,3,end,end+2,end+1,end,end+3,end+2);
  const form=new THREE.BufferGeometry();
  form.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));
  form.setIndex(indices);
  if(repeat) form.setAttribute("uv",new THREE.Float32BufferAttribute(uvs,2));
  form.computeVertexNormals();
  return form;
}

function scalePrimitiveUV(form,item,repeat) {
  const uv=form.attributes.uv;
  const normals=form.attributes.normal;
  for(let i=0;i<uv.count;i++) {
    const axes=item.primitive==="box"
      ? Math.abs(normals.getX(i))>.5 ? [item.d,item.h]
        : Math.abs(normals.getY(i))>.5 ? [item.w,item.d] : [item.w,item.h]
      : Math.abs(normals.getY(i))>.5 ? [2*item.radius,2*item.radius] : [2*Math.PI*item.radius,item.h];
    uv.setXY(i,uv.getX(i)*axes[0]/repeat,uv.getY(i)*axes[1]/repeat);
  }
}

window.prepareMaterialStudy=async (config,tileURLs)=>{
  const loader=new THREE.TextureLoader();
  const materials=new Map();
  async function detailTexture(url) {
    const texture=await loader.loadAsync(url);
    texture.colorSpace=THREE.NoColorSpace;
    texture.wrapS=THREE.RepeatWrapping;
    texture.wrapT=THREE.RepeatWrapping;
    texture.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
    return texture;
  }
  await Promise.all(Object.entries(config.materials).map(async ([key,entry])=>{
    const tile=await detailTexture(tileURLs[key]);
    const colorTile=entry.color_tile_path?await detailTexture(tileURLs[key+":color"]):tile;
    for(const light of [false,true]){
      const color=light?entry.light_color:entry.main_color;
      const pigment=new THREE.MeshStandardMaterial({...constants.material,color,side:THREE.DoubleSide});
      const brushed=new THREE.MeshStandardMaterial({...constants.material,color,side:THREE.DoubleSide,
        map:colorTile,bumpMap:tile,bumpScale:config.bump_scale});
      brushed.onBeforeCompile=shader=>{
        shader.uniforms.brushGain={value:config.albedo_detail_gain};
        shader.uniforms.tonalGain={value:config.tonal_gain ?? 0};
        shader.uniforms.chromaGain={value:config.chroma_gain ?? 0};
        shader.fragmentShader="uniform float brushGain;\nuniform float tonalGain;\nuniform float chromaGain;\n"+shader.fragmentShader;
        const detail=entry.color_tile_path
          ? "vec3 mark = texture2D(map, vMapUv).rgb - 0.5; float tone = dot(mark, vec3(0.2126, 0.7152, 0.0722)); diffuseColor.rgb = max(vec3(0.0), diffuseColor.rgb * (1.0 + tone * tonalGain) + (mark - vec3(tone)) * chromaGain);"
          : "diffuseColor.rgb *= 1.0 + (texture2D(map, vMapUv).r - 0.5) * brushGain;";
        shader.fragmentShader=shader.fragmentShader.replace("#include <map_fragment>",detail);
      };
      brushed.customProgramCacheKey=()=>entry.color_tile_path?"chromatic-brush-detail-v1":"calibrated-brush-detail-v1";
      materials.set(key+":"+light,{pigment,brushed,color});
    }
  }));
  window.materialStudy={config,materials};
  renderer.setPixelRatio(config.pixel_ratio);
  renderer.setSize(...constants.viewport);
};

window.renderExperiment=(model,name,mode="neutral")=>{
  if(group){
    group.traverse(node=>node.geometry?.dispose());
    scene.remove(group);
  }
  group=new THREE.Group();
  const active=window.materialStudy;
  const assignments=[];
  for(const item of model.items){
    let form;
    if(item.primitive==="box") form=new THREE.BoxGeometry(item.w,item.h,item.d);
    if(item.primitive==="cylinder") form=new THREE.CylinderGeometry(item.radius,item.radius,item.h,12);
    if(item.primitive==="strip") form=ribbon(item,active?.config.repeat_m);
    else if(active) scalePrimitiveUV(form,item,active.config.repeat_m);
    let coating=material;
    if(active) {
      const lateral=item.x ?? item.points[0][0];
      const source=item.fragment ?? active.config.connector_materials[lateral<0?"left":"right"];
      const pale=item.primitive!=="box";
      const assigned=active.materials.get(source+":"+pale);
      if(!assigned) throw new Error("Missing source material for "+source);
      if(mode!=="neutral") coating=assigned[mode];
      assignments.push({source,role:item.role,primitive:item.primitive,color:
        mode==="neutral"?constants.material.color:assigned.color});
    }
    const mesh=new THREE.Mesh(form,coating);
    if(item.primitive!=="strip") mesh.position.set(item.x,item.y,item.z);
    mesh.rotation.y=item.angle ?? 0;
    mesh.castShadow=true;
    mesh.receiveShadow=true;
    if(item.primitive==="box") mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(form),edge));
    group.add(mesh);
  }
  scene.add(group);
  const view=constants.cameras[name];
  const halfWidth=view.frameWidth/2;
  const halfHeight=halfWidth*constants.viewport[1]/constants.viewport[0];
  const camera=new THREE.OrthographicCamera(-halfWidth,halfWidth,halfHeight,-halfHeight,.1,120);
  camera.position.set(...view.position);
  camera.up.set(...view.up);
  camera.lookAt(...view.target);
  renderer.render(scene,camera);
  return {elements:group.children.length,triangles:renderer.info.render.triangles,assignments};
};
