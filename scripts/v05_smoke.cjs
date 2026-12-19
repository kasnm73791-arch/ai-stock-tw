// Browser check with actual archived day-K data. No trades or production changes.
const { chromium, devices } = require("playwright");
const { createServer } = require("node:http");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const assert = require("node:assert/strict");
const ROOT = resolve(__dirname, "..");
const assets = new Map([
 ["/", ["index.html","text/html; charset=utf-8"]],
 ["/index.html", ["index.html","text/html; charset=utf-8"]],
 ["/data/v03/history.json", ["data/v03/history.json","application/json"]],
 ["/data/v05/context.json", ["data/v05/context.json","application/json"]],
 ["/manifest.webmanifest", ["manifest.webmanifest","application/manifest+json"]],
 ["/sw.js", ["sw.js","text/javascript"]],
]);
const server = createServer((req,res)=>{
 const item=assets.get(new URL(req.url,"http://localhost").pathname);
 try {
  if(!item)throw Error("Not found");
  const data=readFileSync(resolve(ROOT,item[0]));
  res.writeHead(200,{"Content-Type":item[1],"Cache-Control":"no-store"});
  res.end(data);
 } catch {res.writeHead(404);res.end();}
});
(async()=>{
 await new Promise(r=>server.listen(0,"127.0.0.1",r));
 let browser;
 try {
  browser=await chromium.launch({headless:true});
  const page=await browser.newPage({...devices["iPhone 13"],serviceWorkers:"block"});
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.goto("http://127.0.0.1:"+server.address().port);
  await page.waitForFunction(()=>document.querySelector("#status").textContent.includes("筆有效日K"),{},{timeout:120000});
  assert.equal(await page.locator("#compareRows tr").count(),8);
  await page.locator("#tabScan").click();
  await page.locator("#filter").selectOption("all");
  assert.ok(await page.locator("#stocks .stock").count()>0);
  await page.locator("#stocks .stock").first().click();
  await page.locator("#trackStock").waitFor({state:"visible"});
  assert.match(await page.locator("#detail").innerText(),/研究評分/);
  await page.locator("#trackStock").click();
  assert.ok(await page.locator("#holdPage").isVisible());
  await page.locator("#holdingPrice").fill("100");
  await page.locator("#addHolding").click();
  assert.match(await page.locator("#holdMsg").innerText(),/已儲存/);
  assert.equal(await page.locator("#holdingList [data-remove]").count(),1);
  await page.reload();
  await page.waitForFunction(()=>document.querySelector("#status").textContent.includes("筆有效日K"),{},{timeout:120000});
  await page.locator("#tabHold").click();
  assert.equal(await page.locator("#holdingList [data-remove]").count(),1);
  await page.locator("#holdingList [data-remove]").click();
  assert.equal(await page.locator("#holdingList [data-remove]").count(),0);
  await page.locator("#swing").click();
  await page.locator("#tabTest").click();
  assert.equal(await page.locator("#compareRows tr").count(),8);
  await page.locator("#scope").selectOption("recent");
  assert.equal(await page.locator("#compareRows tr").count(),8);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),"Unexpected horizontal page overflow");
  assert.deepEqual(errors,[]);
  console.log("Mobile viewport smoke: price load, short/swing comparison, scan, details, holding persistence/removal, recent range, responsive width PASS");
 } finally {if(browser)await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
