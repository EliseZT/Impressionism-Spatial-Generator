import {createRequire} from "node:module";
import {resolve,join,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {readFile} from "node:fs/promises";

const here=dirname(fileURLToPath(import.meta.url));
const dependencies=process.argv[2]?resolve(process.argv[2]):here;
const {build}=createRequire(join(dependencies,"package.json"))("esbuild");
const nodeModules=join(dependencies,"node_modules");
const licence=await readFile(join(nodeModules,"three","LICENSE"),"utf8");
await build({
  entryPoints:[join(here,"studio-spatial.mjs")],
  outfile:join(here,"../dist/assets/studio-spatial.js"),
  nodePaths:[nodeModules],
  bundle:true,format:"esm",platform:"browser",minify:true,legalComments:"none",
  footer:{js:"/* Three.js license\n"+licence+"\n*/"},
});
