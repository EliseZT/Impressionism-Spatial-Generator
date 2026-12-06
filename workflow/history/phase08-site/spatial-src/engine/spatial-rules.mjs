// Matrix rows are ordered by default priority. The UI edits these values per run.
export const ruleDefinitions=[
  ["axis","Axis","Planar","direction",["Line","Curve","Plane","Surface"],.68,.60,[0,1.3],20],
  ["alignment","Alignment","Planar","direction",["Line","Plane","Volume"],.60,.60,[0,1.5],25],
  ["repetition","Repetition","Planar","repetition",["Point","Line","Plane","Volume"],.63,.54,[0,1.6],35],
  ["rhythm","Rhythm","Planar","repetition",["Point","Line","Curve","Plane"],.63,.72,[0,1.5],36],
  ["overlap","Overlap","Planar","overlap",["Plane","Surface","Volume"],.60,.62,[0,2.5],42],
  ["contrast","Contrast","Planar","contrast",["Line","Plane","Surface","Volume"],.60,.63,[0,1.5],45],
  ["centrality","Centrality","Planar","centrality",["Point","Volume","Plane"],.46,.44,[0,1.2],46],
  ["figureGround","Figure–Ground","Planar","negativeSpace",["Point","Plane","Surface","Volume","Void"],.60,.52,[0,1.5],50],
  ["densityGradient","Density Gradient","Planar","densityGradient",["Point","Plane","Volume"],.72,.62,[0,1.5],55],
  ["diagonalTension","Diagonal Tension","Planar","diagonal",["Line","Curve","Plane","Surface"],.74,.71,[0,2],60],
  ["fragmentation","Fragmentation","Planar","fragmentation",["Point","Curve","Volume"],.62,.63,[0,1.8],65],
  ["stacking","Stacking","Volumetric","overlap",["Plane","Surface","Volume"],.69,.72,[0,2],68],
  ["suspension","Suspension","Volumetric","fragmentation",["Point","Curve","Plane","Surface"],.72,.76,[0,2],69],
  ["inclination","Inclination","Volumetric","diagonal",["Line","Curve","Plane","Surface"],.72,.74,[0,1.9],70],
  ["intersection","Intersection","Volumetric","overlap",["Line","Plane","Surface","Volume"],.40,.42,[0,1.6],72],
  ["bridging","Bridging","Volumetric","direction",["Line","Curve","Plane","Surface","Volume"],.77,.72,[0,1.6],74],
  ["heightGradient","Height Gradient","Volumetric","density",["Point","Line","Plane","Surface","Volume"],.66,.75,[0,1.7],76],
  ["depthShift","Depth Shift","Volumetric","fragmentation",["Point","Curve","Plane","Surface","Volume"],.66,.66,[0,1.8],80],
  ["spatialRotation","Spatial Rotation","Volumetric","diagonal",["Line","Curve","Plane","Surface","Volume"],.62,.65,[0,1.6],85],
  ["multiLevel","Multi-level Distribution","Volumetric","repetition",["Point","Line","Curve","Plane","Surface","Volume"],.68,.70,[0,2],90],
  ["verticalVoid","Vertical Void","Volumetric","negativeSpace",["Void"],.76,.67,[0,1.8],100],
].map(([id,label,group,feature,kinds,weight,intensity,range,priority])=>({id,label,group,feature,kinds,weight,intensity,range,priority}));

export const defaultRules=Object.fromEntries(ruleDefinitions.map(({id,kinds,weight,intensity,range,priority,feature})=>
  [id,{enabled:true,kinds:[...kinds],weight,intensity,range:[...range],priority,feature}]));

export const featureMatrix=[
  ["Overlap","Layering, overlap","Stacking, intersection, depth shift",["overlap","stacking","intersection","depthShift"]],
  ["Diagonal direction","Diagonal tension","Inclination, spatial rotation",["diagonalTension","inclination","spatialRotation"]],
  ["Repetition","Rhythm, alignment","Multi-level distribution",["rhythm","repetition","alignment","multiLevel"]],
  ["Density","Density gradient","Height gradient, spatial compression",["densityGradient","heightGradient"]],
  ["Fragmentation","Dispersed composition","Suspension, depth shift",["fragmentation","suspension","depthShift"]],
  ["Centrality","Central organization","Vertical core, central void",["centrality","verticalVoid"]],
  ["Negative space","Figure–ground","Vertical void, solid–void relation",["figureGround","verticalVoid"]],
  ["Linear direction","Axis, alignment","Bridging, spatial connection",["axis","alignment","bridging"]],
  ["Contrast","Scale contrast","Height and mass contrast",["contrast","heightGradient"]],
];
