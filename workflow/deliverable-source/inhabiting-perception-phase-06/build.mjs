import {readFile, writeFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {join, resolve} from "node:path";
import {fileURLToPath} from "node:url";

const here = fileURLToPath(new URL(".",import.meta.url));
const dependencies = process.argv[2] ? resolve(process.argv[2]) : here;
const {build} = createRequire(join(dependencies,"package.json"))("esbuild");
const modulePath = join(dependencies,"node_modules");
const license=await readFile(join(modulePath,"three","LICENSE"),"utf-8");
for(const [entry,template,stylesheets,output] of [
  ["hybrid-lab.mjs","hybrid.template.html",["lab.css","hybrid.css"],"Spatial Grammar Lab.html"],
  ["translation-lab.mjs","translation.template.html",["translation.css"],"2D-to-3D Spatial Translation.html"],
]){
  const [built,html,css]=await Promise.all([
    build({entryPoints:[join(here,entry)],nodePaths:[modulePath],bundle:true,format:"iife",
           platform:"browser",minify:true,legalComments:"none",write:false}),
    readFile(join(here,template),"utf-8"),
    Promise.all(stylesheets.map(file=>readFile(join(here,file),"utf-8"))).then(styles=>styles.join("\n")),
  ]);
  const js=built.outputFiles[0].text.replace(/<\/script/gi,"<\\/script");
  const bundled=html.replace("/* CSS_BUNDLE */",()=>css).replace("/* JS_BUNDLE */",()=>js);
  await writeFile(join(here,output),bundled+"\n<!-- Three.js license\n"+license+"\n-->\n");
}
