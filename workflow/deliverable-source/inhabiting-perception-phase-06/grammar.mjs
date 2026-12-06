export const generators = [
  ["lattice", "Beam lattice", "Linear", "Repeated overhead beams establish a directional rhythm."],
  ["fins", "Fin array", "Linear", "Parallel upright planes enclose the edges of a central passage."],
  ["plates", "Stepped plates", "Linear", "Terraced slabs establish a sequence of solid masses and gaps."],
  ["ribbon", "Curved ribbon", "Curvilinear", "A continuous raised strip follows a rising and falling path."],
  ["vault", "Vaulted canopy", "Curvilinear", "Repeated arches span the passage and transition in height."],
  ["field", "Column field", "Distributed", "A seeded concentration of solid columns defines a permeable field."],
  ["hybrid", "Hybrid assembly", "Hybrid", "A ribbon, portal frames and a column field share a central passage."],
];

export const numeric = {
  height: [1.5, 8, .1, 4.7],
  curvature: [0, 1, .01, .65],
  density: [.15, 1, .01, .57],
  thickness: [.12, .9, .01, .29],
  repetition: [2, 14, 1, 7],
  rotation: [-90, 90, 1, 0],
  openness: [0, 1, .01, .63],
  complexity: [8, 64, 1, 28],
  seed: [0, 999999, 1, 614],
};

export const ruleDefaults = {align: true, hierarchy: true, transition: true, passage: true, junctions: true};
export const defaultState = {
  generator: "hybrid",
  study: "manual",
  params: Object.fromEntries(Object.entries(numeric).map(([key, values]) => [key,values[3]])),
  rules: {...ruleDefaults},
};

const range = (index, total) => total === 1 ? 0 : 2*index/(total-1)-1;
const radians = degrees => degrees*Math.PI/180;

export function sanitize(value, studies) {
  const params = {...defaultState.params};
  for (const [key, [low, high, step]] of Object.entries(numeric)) {
    const entry = value?.params?.[key];
    if (typeof entry === "number" && Number.isFinite(entry)) {
      const clamped = Math.min(high,Math.max(low,entry));
      params[key] = step === 1 ? Math.round(clamped) : clamped;
    }
  }
  const rules = {...ruleDefaults};
  for (const key of Object.keys(rules)) {
    if (typeof value?.rules?.[key] === "boolean") rules[key] = value.rules[key];
  }
  return {
    generator: generators.some(([key]) => key === value?.generator) ? value.generator : defaultState.generator,
    study: studies.some(item => item.id === value?.study) ? value.study : "manual",
    params, rules,
  };
}

export function generate(input, study) {
  const p = input.params;
  const r = input.rules;
  // Dataset modifiers are deliberately bounded to keep control effects legible.
  const mix = study ? .38 : 0;
  const horizontal = study?.axisDegrees ?? 0;
  const curvature = p.curvature*(1-mix)+(study?.curve ?? p.curvature)*mix;
  const density = p.density*(1-mix)+(study?.density ?? p.density)*mix;
  const openness = p.openness*(1-mix)+(study?.openness ?? p.openness)*mix;
  const heading = radians(p.rotation + (r.align ? horizontal : 0));
  const width = r.passage ? 1.1 + 3.5*openness : 0;
  const half = width/2;
  const gap = half + .7;
  const count = Math.max(2,Math.round(p.repetition*(.65+.5*density)));
  const items = [];
  let groundControlPoints = 0;
  const members = {box: 0, strip: 0, column: 0};
  let randomState = p.seed >>> 0;
  const random = () => {
    randomState = (Math.imul(randomState,1664525)+1013904223)>>>0;
    return randomState/4294967296;
  };

  const heightAt = (position, scale=1) => {
    const rank = r.hierarchy ? .77+.32*Math.exp(-3*(position-.17)**2) : .95;
    const slope = r.transition ? .89+.18*(position+1)/2 : 1;
    return p.height*scale*rank*slope;
  };

  const box = (x,y,z,w,h,d,role="primary",angle=0) => {
    items.push({kind:"box", x,y,z,w,h,d,role,angle});
    members.box++;
  };
  const column = (x,z,h,radius,role="field") => {
    items.push({kind:"column",x,y:h/2,z,h,radius,sides:p.complexity>=32?24:12,role});
    members.column++;
  };
  const strip = (points,stripWidth,depth,role="primary",arch=false) => {
    items.push({kind:"strip",points,width:stripWidth,depth,role,arch});
    members.strip++;
    groundControlPoints += points.length;
  };
  const portal = (z,h,span,role="secondary") => {
    const size = p.thickness;
    box(-span,h/2,z,size,h,size,role);
    box(span,h/2,z,size,h,size,role);
    box(0,h,z,2*span+size,size,size,role);
  };
  const offset = (t, index) => r.align ? 0 : .45*Math.sin(index*2+t);

  function lattice() {
    const span = gap+1.55;
    for (let i=0;i<count;i++) {
      const t = range(i,count);
      const z = 7*t+offset(t,i);
      const h = heightAt(t);
      if (r.junctions) portal(z,h,span,"primary");
      else box(0,h,z,2*span,p.thickness,p.thickness);
    }
    if (r.junctions) for (const x of [-span,span]) {
      box(x,heightAt(0)*.88,0,p.thickness, p.thickness,14.5,"secondary");
    }
  }

  function fins() {
    for (let i=0;i<count;i++) {
      const t = range(i,count);
      for (const side of [-1,1]) {
        const h = heightAt(t,.92+side*.08);
        const x = side*(gap+1.2) + offset(t,i);
        const span = 2.05-openness*.6;
        box(x,h/2,t*6.5,span,h,p.thickness,"primary",side*offset(t,i)*.45);
        if (r.junctions && i%2===0) box(x,.13,t*6.5,span*1.05,.26,1,"secondary");
      }
    }
  }

  function plates() {
    for (let i=0;i<count;i++) {
      const t = range(i,count);
      const d = Math.min(2.75,11/count+.38);
      for (const side of [-1,1]) {
        const base = (r.transition ? .3+(t+1)*.45 : .55)*heightAt(t,.66);
        const x = side*(gap+1.8);
        box(x,base/2,t*6.3,2.7,base,d,"secondary");
        box(x,base+p.thickness/2,t*6.3,3.35,p.thickness,d+.24,"primary");
      }
    }
  }

  function ribbon(inHybrid=false) {
    const lanes = inHybrid ? 1 : Math.max(1,Math.min(4,Math.round(count/3)));
    for (let lane=0;lane<lanes;lane++) {
      const side = lane%2===0 ? -1 : 1;
      const retreat = (lane>>1)*1.1;
      const stripWidth = inHybrid ? 1.75 : 1.45;
      const base = side*(gap+retreat+stripWidth);
      const points = Array.from({length:p.complexity+1},(_,index) => {
        const t = range(index,p.complexity+1);
        const wave = .5 + .5*Math.sin(Math.PI*(t+.15+lane*.26));
        const x = base+side*curveDisplacement(wave);
        const y = heightAt(t,inHybrid ? .72 : .68)*(1-.45*curvature+.43*curvature*wave);
        return [x,y,t*7];
      });
      strip(points,stripWidth,p.thickness);
      if (r.junctions) for (let i=0;i<count;i++) {
        const point = points[Math.round(i*p.complexity/(count-1))];
        column(point[0],point[2],point[1],p.thickness*.62,"secondary");
      }
    }
  }

  function curveDisplacement(wave) {
    return (2.1-.35*openness)*curvature*wave;
  }

  function vault() {
    const span = gap+1.85;
    for (let i=0;i<count;i++) {
      const t = range(i,count);
      const rise = heightAt(t)*(curvature*.68+.2);
      const springline = heightAt(t)*.58;
      const z = 7*t + offset(t,i);
      const points = Array.from({length:p.complexity+1},(_,index) => {
        const u = range(index,p.complexity+1);
        return [u*span,springline+rise*Math.cos(u*Math.PI/2),z];
      });
      strip(points,Math.max(.38,p.thickness*1.7),p.thickness,"primary",true);
      if (r.junctions) for (const x of [-span,span]) column(x,z,springline,p.thickness*.7,"secondary");
    }
  }

  function field(inHybrid=false) {
    const rows = Math.max(3,count);
    const depth = Math.max(2,Math.round(2+density*3));
    for (let i=0;i<rows;i++) {
      const t = range(i,rows);
      for (let j=0;j<depth;j++) {
        for (const side of (inHybrid ? [1] : [-1,1])) {
          const skip = random();
          const jitter = random()-.5;
          const profile = r.transition ? .78+.22*(t+1)/2 : .9;
          if (skip > .37+density*profile && j!==0) continue;
          const x = side*(gap+1.25+j*.91) + jitter*(r.align?.22:.73);
          const z = t*7 + jitter*(r.align?.38:1.1);
          const h = heightAt(t,(inHybrid?.24:.38)+.48*random())/(1+j*.15);
          column(x,z,h,p.thickness*(.65+.55*random()));
        }
      }
    }
  }

  function hybrid() {
    ribbon(true);
    const frames = Math.max(2,Math.ceil(count*.57));
    for (let i=0;i<frames;i++) {
      const t = range(i,frames);
      const z = t*6.65 + offset(t,i);
      const h = heightAt(t);
      if (r.junctions) portal(z,h,gap+2.5,"secondary");
      else box(0,h,z,2*(gap+2.5),p.thickness,p.thickness,"secondary");
      const panelHeight = h*.72;
      box(-gap-2.55,panelHeight/2,z-.52,p.thickness,panelHeight,.86,"secondary");
    }
    field(true);
  }

  ({lattice,fins,plates,ribbon,vault,field,hybrid})[input.generator]();
  return {
    items, heading, passageWidth: width, density, curvature, openness, members,
    sampledPoints: groundControlPoints,
    study: study?.id ?? "manual",
    sourceFragment: study?.fragmentId ?? null,
    sourceReference: study?.referenceId ?? null,
  };
}
