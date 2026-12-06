import json
from pathlib import Path

output = Path("outputs/inhabiting-perception-reference-translation")
output.mkdir(exist_ok=True, parents=True)
root = Path("D:/桌面/skills/example")
images = [
    ("07c8642f28fa8d5f1ff624323005d690", "Four orthogonal assemblages",
     "Four separate compact assemblies; strong vertical and horizontal organisation, asymmetric silhouette and intermittent disc accents.",
     "Uprights and long horizontal frames", "Short offset plates and selective diagonals", "Discs and short repeated members",
     "orthogonality|attachment|offset layering", "Extend a dominant line and attach a few transverse platforms; keep the light side of the frame open.", ["P01","P06"]),
    ("5ec410aede1bb21e1ef9a2a93fcfc291", "Circular pencil plan and spatial study",
     "Circular and diagonal families intersect a long dividing axis. Arc interiors remain legible; small marks repeat along curved paths.",
     "Long rectilinear divider", "Offset arcs and low ring-like boundaries", "Repeated small dots and short parallel lines",
     "straight–curve contrast|junction|local enclosure", "Use one straight reference line, then bend local ribs only at selected anchors and protect the centre of the arc.", ["P01","P08"]),
    ("6e288660f42178b093c97ca1051db380", "Diagonal timber and slat relief",
     "Long diagonal bands and an orthogonal perimeter remain distinct. Parallel thin members create rhythmic density; dark gaps mark separation.",
     "Dominant diagonal track", "Rectangular border and transverse rack", "Closely spaced slats",
     "directional contrast|layered crossing|repetition", "Give one diagonal axis continuity across grouped zones; use repeated slender members within one zone.", ["P01","P06"]),
    ("e476f67523399e3054cc1a6de6e46d74", "Radial white courtyard",
     "A large open centre dominates. The irregular outer rhythm and fragmented inward platforms contrast with the circular edge.",
     "Raised ring around an open centre", "Radial platforms and interrupted perimeter", "Small figures and thin ribs",
     "radial attachment|shared void|edge interruption", "Reserve a courtyard before placing radial attachments; keep entry gaps and avoid mirroring every bay.", ["P08"]),
    ("a071ef1c569d712e394f134943debe4c", "Curved enclosures and elevated connector",
     "Circular and sinuous boundaries distinguish several enclosures. A line-like element crosses at a higher apparent level; openings interrupt enclosure edges.",
     "Continuous curved partition family", "Circular rooms and elevated connection", "Openings and slender details",
     "enclosure|opening|elevated crossing", "Use a ring with openings and route a shared tie above the unfilled core.", ["P02","P08"]),
    ("ee72e1a9d4cd303b6462cac39f0b52d7", "Red diagonal spatial model",
     "Several elongated red planes converge on a narrow junction. Relative lengths mark hierarchy. Clear parts leave apparent depth between long members.",
     "Long oblique walls", "Branch plane family and cross-junction", "Short contrasting horizontal pieces",
     "convergence|directional contrast|intentional gap", "Attach subordinate lines to a shared spine at selected junctions; keep the interstitial gap continuous.", ["P01"]),
    ("c9e5bc38ed86b0a30cf35f6f1cda490e", "Tall white and transparent framework",
     "The silhouette is vertical. A narrow upright family ties together staggered horizontal levels; solid parts alternate with large open bays.",
     "Vertical core and taller uprights", "Offset cantilevers and open terraces", "Thin linear rails",
     "vertical progression|selective occupancy|horizontal extension", "Generate shared tiers around the core and fill selected bays according to source hierarchy.", ["P02","P04","P06"]),
    ("8ccd2b564348c0bf6effbfc7dabd56de", "Axonometric curved and rectilinear print, plate numbered 43",
     "Long oblique members set a continuous axis. Large arcs contrast with the linear bands, which cross at discernible positions.",
     "Dominant axis and long parallel track", "Broad curved trajectories and short perpendicular bands", "Repeated slender uprights",
     "orthogonal cross-links|curvilinear tension|cross-level layering", "Assign the main line higher continuity and use segmented curves at a few subordinate connections.", ["P01","P04","P08"]),
    ("5bfc11f3326801866426a31bc966d2fd", "Monochrome open spatial assemblage",
     "Open rectangular outlines contain and overlap denser planes. Vertical slabs balance extended horizontal bars without mirror symmetry.",
     "Tall slabs and open perimeter frames", "Offset suspended-looking planes", "Parallel thin line groups",
     "frame and void|nesting|asymmetrical balance", "Place a perimeter and hierarchy before infilling it; preserve an open square and give sparse planes a shared support.", ["P01","P02","P06"]),
    ("132bb434a239aad3d1fb689b63e1afa4", "Story of Oshun, caption visible in supplied image",
     "Multiple cylindrical clusters have repeated but varying radii and incomplete partitions. The overall layout is a network of open and enclosed spaces.",
     "Several curved enclosures", "Links and offset inner walls", "Closely spaced repeated ribs and small rings",
     "radial rhythm|gap|local enclosure", "Keep arcs and entrances incomplete and group repeated ribs by supporting module.", ["P08"]),
]
records = []
for n, (name,title,observation,primary,secondary,tertiary,relations,rule,prototypes) in enumerate(images, 1):
    path = root / (name+".jpg")
    assert path.is_file(), path
    records.append(dict(referenceId=f"U{n:02}",title=title,referenceImagePath=str(path),availability="Reviewed supplied image",
        observedComposition=observation,dominantSpatialOrganisation=primary,primaryStructure=primary,
        secondaryStructure=secondary,tertiaryElements=tertiary,spatialRelationshipTypes=relations.split("|"),
        suggestedParametricRule=rule,applicablePrototypeIds=prototypes,
        interpretation="Visual reading of the supplied view. Hidden joints, exact dimensions, physical support and attribution are unverified.",
        confidence="High for visible organisation; provisional for model depth and connections."))

online = [
    ("W01","Rietveld Schröder House","https://www.rietveldschroderhuis.nl/en","Horizontal and vertical lines, open corner and transitions between inside and outside.","Separate the organising frame from selective infill.",["P01","P06"]),
    ("W02","Prounenraum · El Lissitzky","https://vanabbemuseum.nl/en/collection-research/collection/prounenraum","Geometric forms are organised across the surfaces of a small enterable room.","Carry an alignment across intersecting planes while keeping the interior open.",["P02","P06"]),
    ("W03","Architectural Fantasies · Iakov Chernikhov","https://www.moma.org/collection/works/515","The museum identifies a composition built from straight and curved lines, planes, surfaces and volumes, including diagonals and ellipses.","Keep the strongest straight line continuous and place curves at selected junctions.",["P01","P04"]),
    ("W04","Monument to the Third International · Vladimir Tatlin","https://www.moma.org/documents/moma_catalogue_2145_300062983.pdf#page=26","The documented model has a vertical progression of open diagonal and spiralling structure.","Generate a sequence of rotating levels linked to a single core.",["P04"]),
    ("W05","Linear Construction in Space No. 1 · Naum Gabo","https://www.kettlesyard.cam.ac.uk/objects/linear-construction-in-space-no-1/","Fine repeated lines define surfaces around open volume.","Use ribs to describe curved surfaces and keep the inside empty.",["P02","P08"]),
    ("W06","Rolex Learning Center · SANAA","https://www.epfl.ch/campus/visitors/buildings/rolex-learning-center/building/","EPFL documents a continuous undulating space with patios.","Design the courtyard first and keep openings in its edge.",["P08"]),
    ("W07","Habitat 67 · Moshe Safdie","https://cac.mcgill.ca/moshesafdie/fullrecord.php?ID=10816&d=1","The archive describes prefabricated units stepped to form terraces, connected by common circulation.","Vary occupancy at a common bay spacing and reserve gaps.",["P06"]),
]
for key,title,url,observed,rule,protos in online:
    records.append(dict(referenceId=key,title=title,referenceImagePath=url,availability="Publisher reference",
        observedComposition=observed,suggestedParametricRule=rule,applicablePrototypeIds=protos,
        interpretation="A rule inferred for this design study. Source imagery, exact dimensions and complete models are excluded.",
        confidence="Institutional source. Parametric interpretation is a design decision."))
(output/"reference-analysis.json").write_text(json.dumps(records,ensure_ascii=False,indent=2)+"\n",encoding="utf8")
report=["# Reference analysis","",
        "All ten supplied images were accessible. The table records visible relationships and the corresponding design inference. The before condition is the last Studio generation, saved before this refactor.","",
        "## Supplied studies",""]
for item in records[:10]:
    report.extend([f"### {item['referenceId']} · {item['title']}","",item["observedComposition"],"",
                   f"**Rule implemented or used to guide a prototype** · {item['suggestedParametricRule']} "
                   f"({', '.join(item['applicablePrototypeIds'])}).",""])
report.extend(["## Online precedents","","The rules below are interpretations for the prototype.",""])
for item in records[10:]:
    report.append(f"- **{item['title']}** · {item['observedComposition']} {item['suggestedParametricRule']} "
                  f"[Institutional source]({item['referenceImagePath']})")
(output/"Reference Analysis.md").write_text("\n".join(report)+"\n",encoding="utf8")
