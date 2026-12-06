export const setups = [
  {id:"a-direct", label:"A · Direct translation", grammar:"direct", matching:"none"},
  {id:"b-constructivist", label:"B · Constructivist mapping", grammar:"constructivist", matching:"weighted"},
  {id:"c-field", label:"C · Curvilinear field mapping", grammar:"field", matching:"weighted"},
  {id:"d-hybrid", label:"D · Hybrid mapping", grammar:"hybrid", matching:"weighted"},
  {id:"baseline-random", label:"Random references · Constructivist mapping", grammar:"constructivist", matching:"random"},
];

export const constants = {
  seed:706,
  passageHalfWidth:1.12,
  memberThickness:.22,
  heightBase:1.0,
  heightContrastGain:3.6,
  siteWidth:18,
  siteDepth:15,
  curveSamples:32,
  viewport:[1080,810],
  material:{color:"#f0f0ec",roughness:.86},
  platform:{color:"#dfdfda",thickness:.26,gridSpacing:1},
  background:"#e9ebe7",
  lighting:{hemisphere:{sky:"#ffffff",ground:"#9b9b9b",intensity:1.58},
            directional:{color:"#ffffff",intensity:2.15,position:[-11,19,9],shadowMapSize:2048}},
  cameras:{
    axon:{position:[20,16,22],target:[0,1,0],up:[0,1,0],frameWidth:25.2},
    plan:{position:[0,29,0],target:[0,0,0],up:[0,0,-1],frameWidth:23.5},
  },
};

const clamp = (value,low,high)=>Math.min(high,Math.max(low,value));
const radians = degrees=>degrees*Math.PI/180;
const zero = value=>value ?? 0;
const lerp = (a,b,t)=>a+(b-a)*t;
const axialAngle = features => {
  const choices = Array.from({length:8},(_,index)=>zero(features["direction_"+index]));
  const strongest = choices.indexOf(Math.max(...choices));
  const theta = strongest*22.5+11.25;
  return theta>90 ? theta-180 : theta;
};

function randomFor(identity) {
  let state = constants.seed;
  for (const char of identity) state = Math.imul(state ^ char.charCodeAt(0),16777619)>>>0;
  return ()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};
}

function profile(layer,mode) {
  const a = layer.features;
  const b = layer.matched[mode]?.features ?? a;
  const angleA = axialAngle(a);
  const angleB = axialAngle(b);
  const turn = f=>zero(f.turn_gentle_share)+.52*zero(f.turn_sharp_share);
  return {
    angle:radians(layer.rotation_y_degrees + (mode==="none" ? clamp(angleA,-40,40) : clamp(angleB,-43,43))),
    height:constants.heightBase+constants.heightContrastGain*zero(a.lightness_contrast),
    density:clamp(.22+1.02*lerp(zero(a.edge_share),zero(b.edge_share),.7),.22,.86),
    curvature:clamp(lerp(turn(a),turn(b),.55)*1.75,.14,.91),
    repetition:2+Math.round(4*clamp(lerp(zero(a.tensor_coherence),zero(b.tensor_coherence),.67),0,1)),
    open:clamp(lerp(zero(a.quiet_share),zero(b.quiet_share),.65),.02,.95),
    reference:layer.matched[mode]?.id ?? null,
  };
}

function placement(layer,profile,dx,dz) {
  const [x,z]=layer.center_xz;
  return [x+dx*Math.cos(profile.angle)+dz*Math.sin(profile.angle),
          z-dx*Math.sin(profile.angle)+dz*Math.cos(profile.angle)];
}

function sideOffset(layer,x,halfExtent=0) {
  const side = Math.sign(layer.center_xz[0]);
  return side*Math.max(Math.abs(x)*Math.sign(x)*side,constants.passageHalfWidth+halfExtent+.13);
}

export function createComposition(collage,setup) {
  const items = [];
  const transforms = [];
  const box = (fragment,x,y,z,w,h,d,angle,role) =>
    items.push({primitive:"box",fragment,x,y,z,w,h,d,angle,role});
  const cylinder = (fragment,x,z,h,radius,role) =>
    items.push({primitive:"cylinder",fragment,x,y:h/2,z,h,radius,role});
  const strip = (fragment,points,width,thickness,role) =>
    items.push({primitive:"strip",fragment,points,width,thickness,role});
  const connector = (a,b,y,width,role)=>{
    const dx=b[0]-a[0], dz=b[1]-a[1];
    box(null,(a[0]+b[0])/2,y,(a[1]+b[1])/2,Math.hypot(dx,dz),.21,width,Math.atan2(-dz,dx),role);
  };

  function direct(layer,p) {
    // Translate the local extent, directional response and luminance contrast.
    const fragment=layer.fragment_id;
    const [x,z]=layer.center_xz;
    const [w,d]=layer.bounding_size_xz;
    const length=clamp(Math.max(w,d)*.91,1.15,5);
    const width=clamp(Math.min(w,d)*.28,.25,1.18);
    const shouldRise=d>w;
    const h=p.height*(shouldRise?1.12:.25);
    box(fragment,x,h/2,z,shouldRise?width:length,h,shouldRise?length*.31:width,p.angle,"feature extrusion");
    const ribs=1+Math.round(p.density*3);
    for (let i=0;i<ribs;i++) {
      const along=length*((i+1)/(ribs+1)-.5);
      const [cx,cz]=placement(layer,p,along,width*.9);
      box(fragment,cx,h*.64,cz,width*.36,h*1.28,width*.67,p.angle,"local rhythm");
    }
  }

  function constructivist(layer,p,reduced=false) {
    const fragment=layer.fragment_id;
    const count=reduced?Math.max(2,p.repetition-2):p.repetition;
    const length=clamp(Math.max(...layer.bounding_size_xz),2.15,5.1);
    const thickness=constants.memberThickness;
    // Reference direction provides a local axis. The common passage clips inward positions.
    const datum=layer.center_xz[1]>0?1:.91;
    for (let i=0;i<count;i++) {
      const t=i/(count-1);
      const [x,z]=placement(layer,p,0,(t-.5)*length*.85);
      const height=p.height*datum*(.44+.63*Math.sin((.16+.68*t)*Math.PI));
      const span=lerp(1.20,2.25,p.density);
      const safe=sideOffset(layer,x,span*.56);
      box(fragment,safe,height/2,z,span,height,thickness,p.angle,"repeated planes");
      if (!reduced && i%2===0) {
        box(fragment,safe,height,z,span*(1.13-p.open*.28),thickness,.94,p.angle,"overlapping plate");
      }
    }
    if (!reduced) {
      const [x,z]=layer.center_xz;
      box(fragment,sideOffset(layer,x,.65),.16,z,.65,.32,length,p.angle,"longitudinal datum");
    }
  }

  function field(layer,p,reduced=false) {
    const fragment=layer.fragment_id;
    const random=randomFor(fragment);
    const count=Math.round((reduced?7:13)+(reduced?11:20)*p.density);
    const length=clamp(Math.max(...layer.bounding_size_xz),2.4,5.3);
    for (let i=0;i<count;i++) {
      const t=random(), radial=.32+random()*.95;
      const [x,z]=placement(layer,p,(random()-.5)*length*.7,(t-.5)*length);
      const high=.28+p.height*(reduced?.45:.7)*(1-.47*p.open)*Math.sin(Math.PI*(.12+t*.76))*radial;
      const radius=.10+random()*.14;
      cylinder(fragment,sideOffset(layer,x,radius),z,high,radius,"gradient field");
    }
    if (!reduced) {
      const points = Array.from({length:constants.curveSamples+1},(_,i)=>{
        const t=i/constants.curveSamples;
        const [x,z]=placement(layer,p,(Math.sin(Math.PI*t)-.32)*p.curvature*2,(t-.5)*length);
        return [sideOffset(layer,x,.58),p.height*(.25+p.curvature*.48*Math.sin(Math.PI*t)),z];
      });
      strip(fragment,points,.56+p.curvature*.4,.16,"local curved trajectory");
    }
  }

  for (const layer of collage.layers) {
    const p=profile(layer,setup.matching);
    transforms.push({fragment:layer.fragment_id,anchor:layer.center_xz,angle_radians:p.angle,...p});
    if (setup.grammar==="direct") direct(layer,p);
    if (setup.grammar==="constructivist") constructivist(layer,p);
    if (setup.grammar==="field") field(layer,p);
    if (setup.grammar==="hybrid") {
      constructivist(layer,p,true);
      field(layer,p,true);
    }
  }

  if (setup.grammar==="constructivist") {
    for (const side of [-1,1]) {
      const [a,b]=transforms.filter(row=>Math.sign(row.anchor[0])===side).sort((a,b)=>a.anchor[1]-b.anchor[1]);
      connector(a.anchor,b.anchor,Math.min(a.height,b.height)*.7,.37,"side alignment tie");
    }
  }
  if (setup.grammar==="field" || setup.grammar==="hybrid") {
    const sides=setup.grammar==="hybrid"?[-1,1]:[1];
    for (const side of sides) {
      const pair=transforms.filter(row=>Math.sign(row.anchor[0])===side).sort((a,b)=>a.anchor[1]-b.anchor[1]);
      const [a,b]=pair;
      const points=Array.from({length:constants.curveSamples+1},(_,i)=>{
        const t=i/constants.curveSamples;
        const x=lerp(a.anchor[0],b.anchor[0],t)+side*(.83+Math.sin(Math.PI*t)*1.25);
        const y=lerp(a.height,b.height,t)*(.72+.11*Math.cos(t*Math.PI*2));
        return [x,y,lerp(a.anchor[1]-.8,b.anchor[1]+.8,t)];
      });
      strip(null,points,setup.grammar==="hybrid"?1.08:.70,.23,"linked side ribbon");
      if (setup.grammar==="hybrid") for (const index of [1,11,21,31]) {
        const [x,y,z]=points[index];
        cylinder(null,x,z,y,.14,"ribbon junction");
      }
    }
  }

  return {...setup,transforms,items};
}
