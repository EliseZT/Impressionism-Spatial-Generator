import assert from "node:assert/strict";
import {resolve,join} from "node:path";
import {chromium} from "./phase06-build/node_modules/playwright-core/index.mjs";

const base=process.argv[2]??"http://127.0.0.1:8769";
const out=resolve("outputs/inhabiting-perception-phase-08");
const browser=await chromium.launch({headless:true,args:["--use-angle=swiftshader"]});
try {
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  const errors=[];
  page.on("pageerror",error=>errors.push(String(error)));
  page.on("response",response=>{
    if(response.status()>=400 && !response.url().endsWith("/favicon.ico")) errors.push(response.status()+" "+response.url());
  });
  const go=async route=>assert.ok((await page.goto(base+route))?.ok());
  await go("/");
  await page.waitForFunction(()=>document.querySelectorAll(".collection-item").length===3);
  assert.deepEqual(await page.locator(".collection-item .stat").allTextContents(),["300","300","84"]);
  await page.locator(".hero-figure img").evaluate(node=>node.decode());
  await page.screenshot({path:join(out,"introduction-preview.png")});
  await page.getByRole("link",{name:"Browse the archive"}).click();
  await page.waitForFunction(()=>document.querySelectorAll(".record-card").length===24);
  await page.getByRole("button",{name:"Next",exact:true}).click();
  assert.match(await page.locator("#archive-count").textContent(),/25–48 of 300/);
  await page.getByRole("link",{name:/Abstract Composition/}).click();
  await page.waitForFunction(()=>document.querySelectorAll(".record-card").length===24);
  await page.getByLabel("Prototype subset").check();
  assert.match(await page.locator("#archive-count").textContent(),/of 25/);
  await page.getByLabel("Search records").fill("abstract_015");
  await page.waitForFunction(()=>document.querySelectorAll(".record-card").length===1);
  await page.locator(".record-open").click();
  assert.equal(await page.getByRole("dialog").isVisible(),true);
  assert.equal(await page.getByRole("link",{name:"Original source"}).count(),1);
  await page.getByRole("button",{name:"Close",exact:true}).click();
  await page.getByLabel("Search records").fill("");
  await page.screenshot({path:join(out,"archive-preview.png")});
  await page.getByRole("link",{name:/Natural Landscape Audio/}).click();
  await page.waitForFunction(()=>document.querySelectorAll("#record-grid audio").length===24);
  assert.match(await page.locator("#archive-count").textContent(),/of 84/);
  await page.getByLabel("Search records").fill("nature_046");
  assert.match(await page.locator("#archive-count").textContent(),/0 matching/);
  await page.getByLabel("Search records").fill("");
  await page.locator("#record-grid audio").first().evaluate(node=>{node.preload="auto";node.load();});
  await page.waitForFunction(()=>document.querySelector("#record-grid audio").readyState>=2);
  assert.ok(await page.locator("#record-grid audio").first().evaluate(node=>node.duration>=11.9));

  await go("/atlas/?fragment=painting_141_sem_001");
  await page.waitForFunction(()=>document.querySelectorAll(".match-card").length===5);
  assert.equal(await page.locator("#fragment-count").textContent(),"159 fragments");
  assert.equal(await page.locator(".match-card .record-meta").first().textContent(),"abstract_015");
  assert.equal(await page.locator(".sound-row").count(),5);
  await page.screenshot({path:join(out,"atlas-preview.png")});
  await page.getByRole("button",{name:"Random baseline"}).click();
  assert.equal(await page.locator(".match-card .record-meta").first().textContent(),"abstract_034");
  await page.locator(".sound-row audio").first().evaluate(node=>{node.preload="auto";node.load();});
  await page.waitForFunction(()=>document.querySelector(".sound-row audio").readyState>=2);
  assert.ok(Math.abs(await page.locator(".sound-row audio").first().evaluate(node=>node.duration)-2)<.02);
  await page.getByLabel("Category",{exact:true}).selectOption("water");
  assert.equal(await page.locator("#fragment-count").textContent(),"11 fragments");
  await go("/archive/?dataset=impressionist&item=painting_141");
  await page.waitForFunction(()=>document.querySelector("#record-modal").open);
  await page.getByRole("link",{name:"Find in Atlas"}).click();
  await page.waitForFunction(()=>document.querySelectorAll(".match-card").length===5);
  assert.equal(await page.locator("#fragment-count").textContent(),"8 fragments");
  await page.setViewportSize({width:390,height:820});
  for(const route of ["/","/archive/?dataset=audio","/atlas/"]){
    await go(route);
    const target=route.startsWith("/archive")?".record-card":route.startsWith("/atlas")?".match-card":".hero h1";
    await page.locator(target).first().waitFor();
    assert.equal(await page.evaluate(()=>document.body.scrollWidth<=window.innerWidth),true,route);
  }
  assert.deepEqual(errors,[]);
  console.log("Verified all three pages, archive search, subset and status filters, pagination, record details, cross-links, both atlas ranking modes, real audio decoding and mobile widths.");
} finally {
  await browser.close();
}
