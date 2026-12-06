import {chromium} from "./phase06-build/node_modules/playwright-core/index.mjs";
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:390,height:850}});
await page.goto("http://127.0.0.1:8769/studio/?fragment=painting_141_sem_001");
await page.waitForFunction(()=>document.querySelector("#export-collage").disabled===false);
await page.waitForTimeout(380);
console.log(await page.evaluate(()=>({view:window.innerWidth,body:document.body.scrollWidth,out:[...document.querySelectorAll("*")].filter(x=>x.getBoundingClientRect().right>innerWidth+1).slice(0,15).map(x=>[x.tagName,x.id,x.className,x.getBoundingClientRect().right])})));
await browser.close();
