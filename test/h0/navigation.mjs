import {readFileSync} from "node:fs";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
const {css}=await postcss([tailwind()]).process(readFileSync("app/globals.css","utf8"),{from:"app/globals.css"});
import { build } from "esbuild";
import { chromium } from "playwright";
import assert from "node:assert/strict";

const source = `
import {createRoot} from "react-dom/client";
import {AppNav} from "./components/app-nav";
import {OrderForm} from "./app/ordine/order-form";
import {brand} from "./lib/brand";
import {confirm,ConfirmDialogProvider} from "./components/app-ui/confirm";
import {Sheet} from "./components/app-ui/sheet";
import {ConfirmDialog} from "./components/ui/confirm-dialog";
import {useState} from "react";
import {roleVarsCss} from "./lib/brand/roles";
document.head.appendChild(document.createElement("style")).textContent=roleVarsCss(brand.theme);
window.locale=brand.locale;
window.events=[];window.saved=null;
window.before=confirm({title:"Early"});
const root=createRoot(document.getElementById("root"));
function Nested(){
 const [pending,setPending]=useState(false);
 const [open,setOpen]=useState(false);
 const [error,setError]=useState(false);
 return <Sheet title="Parent" open onRequestClose={()=>{}}>
  <button onClick={()=>setOpen(true)}>Ask</button>
  <ConfirmDialog title="Confirm" open={open} pending={pending} message={error?"Failure":"Question"}
   confirmLabel="Apply" cancelLabel="Cancel" closeLabel="Close" onCancel={()=>setOpen(false)}
   onConfirm={()=>{setPending(true);window.events.push("apply");window.rejectAction=()=>{setPending(false);setError(true)}}}/>
 </Sheet>
}
window.show=path=>{
 window.path=path;
 root.render(<AppNav admin={null} unreadCount={11} name="Test" email="test@example.invalid"
   appName={brand.appName} logoUrl={brand.logoUrl} showName unseenNews={false}>
   <ConfirmDialogProvider/>
   {path==="/ordine"&&<OrderForm cycleId="demo" cycleTitle="Test" pickups={[]} openedAt="2026-01-01" serverNow="2026-01-02"
     products={[{productId:"one",name:"Banana",unitPrice:"2",sortOrder:1}]} productOrder="manual"
     existingLines={[]} resumedDraft={window.saved} serverStateKey="" balance={20} saveAction={()=>window.events.push("confirm")}/>}
   {path==="/nested"&&<Nested/>}
 </AppNav>);
};
window.show("/famiglia");`;
const mocks = {
  "next/navigation": 'const router={refresh(){window.events.push("refresh")}}; export const useRouter=()=>router,usePathname=()=>window.path,useSearchParams=()=>new URLSearchParams()',
  "next/link": 'export default ({href,children,...props})=><a {...props} href={href} onClick={e=>{props.onClick?.(e);e.preventDefault();window.show(href)}}>{children}</a>',
  "next/image": 'export default ({src,alt})=><img src={src} alt={alt}/>',
  "@/lib/actions/push-usage": 'export async function recordPushClientUsage(){}',
  "@/lib/actions/order": 'export async function saveOrderDraft(id,lines){window.events.push("save");window.saved={lines,dropped:0};return {ok:true}} export async function discardOrderDraft(){window.events.push("discard")} export function loadLastOrderForPrefill(){}',
};
const browser = await chromium.launch();
try {
  for (const [appName,locale,primary] of [["Member","it","#186533"],["Demo","es","#415388"],["Example","en","#774411"]]) {
    const logoUrl="/"+appName+".png";
    const config=JSON.stringify({appName,shortName:appName,locale,theme:{primary},logoUrl});
    const result=await build({stdin:{contents:source,loader:"tsx",resolveDir:process.cwd()},bundle:true,write:false,jsx:"automatic",
      define:{"process.env.NODE_ENV":'"production"',"process.env.NEXT_PUBLIC_BRAND_JSON":JSON.stringify(config),"process.env":"{}"},
      plugins:[{name:"isolated",setup(b){
        b.onResolve({filter:/.*/},({path})=>Object.hasOwn(mocks,path)?{path,namespace:"mock"}:undefined);
        b.onLoad({filter:/.*/,namespace:"mock"},({path})=>({contents:mocks[path],loader:"tsx",resolveDir:process.cwd()}));
      }}]});
    const page=await browser.newPage({viewport:{width:390,height:844}});
    page.setDefaultTimeout(4000);
    page.on("pageerror",err=>console.error(err.message));
    await page.route("**/*",route=>route.abort());
    await page.setContent('<div id="root"></div>');
    await page.addStyleTag({content:css});
    await page.addScriptTag({content:result.outputFiles[0].text});
    await page.locator("header img").first().waitFor({state:"attached"});
    assert.equal(await page.evaluate(()=>window.locale),locale);
    assert.ok(await page.evaluate(p=>[...document.querySelectorAll("style")].some(s=>s.textContent.toLowerCase().includes(p)),primary));
    assert.equal(await page.locator('header a[href="/profilo"]').getAttribute("aria-current"),"page");
    assert.equal(await page.evaluate(()=>window.before),false);
    assert.equal(await page.locator("header img").first().getAttribute("alt"),appName);
    assert.equal(await page.locator("header img").first().getAttribute("src"),logoUrl);
    assert.equal(await page.locator('header a[href="/notifiche"]').count(),1);
    assert.match(await page.locator('header a[href="/notifiche"]').innerText(),/9\+/);
    const show=path=>page.evaluate(p=>window.show(p),path);
    await show("/ordine");
    const add=page.locator('button[aria-label*="Banana"]').last();
    await add.waitFor();
    await show("/");
    await show("/ordine");
    await add.click();
    await page.locator('nav a[href="/ordine"]').last().click();
    await show("/");
    await page.waitForFunction(()=>window.events.includes("save"));
    await show("/ordine");
    await page.waitForFunction(()=>document.querySelectorAll('button[aria-label*="Banana"]').length>=2);
    assert.deepEqual(await page.evaluate(()=>window.events),["save"]);
    assert.equal(await page.evaluate(()=>window.saved.lines[0].quantity),1);
    await show("/nested");
    await page.getByText("Ask",{exact:true}).click();
    const apply=page.getByText("Apply",{exact:true});
    await apply.click();
    assert.ok(await apply.isDisabled());
    await page.evaluate(()=>window.rejectAction());
    await page.getByText("Failure",{exact:true}).waitFor();
    await page.keyboard.press("Escape");
    await apply.waitFor({state:"hidden"});
    await page.getByText("Ask",{exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.events),["save","apply"]);
    await page.close();
    console.log("Passed",locale);
  }
} finally { await browser.close(); }
