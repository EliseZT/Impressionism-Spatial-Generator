export const precedents=[
  {id:"W01",title:"Rietveld Schröder House",url:"https://www.rietveldschroderhuis.nl/en",rule:"Independent horizontal and vertical planes share a common frame."},
  {id:"W02",title:"Prounenraum · El Lissitzky",url:"https://vanabbemuseum.nl/en/collection-research/collection/prounenraum",rule:"Extend alignments across intersecting spatial planes and preserve an open centre."},
  {id:"W03",title:"Architectural Fantasies · Iakov Chernikhov",url:"https://www.moma.org/collection/works/515",rule:"Give a rectilinear spine precedence and admit curves at selected junctions."},
  {id:"W04",title:"Monument to the Third International · Vladimir Tatlin",url:"https://www.moma.org/documents/moma_catalogue_2145_300062983.pdf#page=26",rule:"Arrange successive levels around one vertical progression with a bounded turn."},
  {id:"W05",title:"Linear Construction in Space No. 1 · Naum Gabo",url:"https://www.kettlesyard.cam.ac.uk/objects/linear-construction-in-space-no-1/",rule:"Use repeated lines to define a surface around unfilled space."},
  {id:"W06",title:"Rolex Learning Center · SANAA",url:"https://www.epfl.ch/campus/visitors/buildings/rolex-learning-center/building/",rule:"Use a shared courtyard to organise contiguous space and preserve entry gaps."},
  {id:"W07",title:"Habitat 67 · Moshe Safdie",url:"https://cac.mcgill.ca/moshesafdie/fullrecord.php?ID=10816&d=1",rule:"Repeat a bay size while selectively occupying and stepping modules to preserve open terraces."},
];

const definitions=[
  ["P01","Orthogonal assemblage",["U01","U03","U06","W01","W03"],"Crossed axes, elevated spine and offset supported planes","hybrid", [.92,.48,.32,.45,.63,.52,.52,.70]],
  ["P02","Frame and void",["U07","U09","W02","W05"],"Open perimeter frame with a sheltered core and nested members","nested",[.76,.38,.30,.66,.61,.66,.92,.70]],
  ["P04","Twisted vertical sequence",["U07","W04"],"Progressive rotation about a shared vertical spine","height",[.54,.69,.56,.78,.70,.85,.58,.64]],
  ["P06","Modular spatial framework",["U01","U03","U07","W01","W02","W07"],"Selectively occupied bays at shared discrete elevations","depth",[.90,.28,.24,.48,.86,.68,.55,.86]],
  ["P08","Radial courtyard",["U04","U05","U10","W05","W06"],"Broken ring around a reserved courtyard with radial ties","nested",[.34,.43,.87,.88,.63,.48,.95,.66]],
];
const signals=["orthogonality","diagonal","curvature","centrality","repetition","layering","void","connectivity"];
const weights=[.14,.08,.14,.11,.10,.11,.17,.15];
export const prototypes=Object.fromEntries(definitions.map(([id,title,refs,topology,layerMode,vector])=>
  [id,{id,title,refs,topology,layerMode,features:Object.fromEntries(signals.map((key,i)=>[key,vector[i]])),
    geometry:["Line","Plane","Volume","Curve","Point"],version:1}]));
export const deferredPrototypes=["P03 Dynamic central cluster","P05 Curvilinear tension","P07 Vertical spatial montage","P09 Tensile surface system","P10 Nodal connection"];
export const translateDefaults={
  position:.83,orientation:.72,overlap:.84,hierarchy:.80,vertical:.68,depth:.61,local:.70,integration:.72,
  prototypeInfluence:.75,connection:.78,void:.65,rotation:.44,repetition:.58,randomness:.18,layerMode:"automatic",primary:"auto",secondary:"auto",
};

export function rankSpatial(features){
  return Object.values(prototypes).map(prototype=>({
    id:prototype.id,distance:signals.reduce((sum,key,i)=>sum+Math.abs(features[key]-prototype.features[key])*weights[i],0),
  })).sort((a,b)=>a.distance-b.distance||a.id.localeCompare(b.id));
}
