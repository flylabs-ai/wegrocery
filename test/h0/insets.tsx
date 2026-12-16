import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
import { chromium } from "playwright";
import { AppShell } from "../../components/shell/app-shell";
import { ShellSkeleton } from "../../components/shell-skeleton";
import { OrderTotals } from "../../app/ordine/order-totals";

async function checkInsets() {
  const { css } = await postcss([tailwind()]).process(readFileSync("app/globals.css", "utf8"), { from: "app/globals.css" });
  const shell = renderToStaticMarkup(
    <AppShell pathname="/ordine" labels={{skip:"Skip",navigation:"Navigation",more:"More",close:"Close"}}
      items={[{href:"/",label:"Home",icon:"H"},{href:"/ordine",label:"Order",icon:"O"}]} brand="Home">
      <div style={{height:900}}>Products</div>
      <OrderTotals orderTotal={10} payAmount={null} afterBalance={20} walletFeeCents={0}
        hasOrder={false} isPending={false} error={null} onConfirm={() => {}} />
    </AppShell>);
  const loading = renderToStaticMarkup(<ShellSkeleton />);
  const browser = await chromium.launch();
  const failures: string[] = [];
  try {
    const page = await browser.newPage();
    await page.route("**/*", route => route.abort());
    for (const width of [667, 852]) for (const [left,right] of [[48,12],[12,48],[0,0]]) {
      await page.setViewportSize({width,height:375});
      const style = css.replaceAll("env(safe-area-inset-left)", left+"px")
        .replaceAll("env(safe-area-inset-right)", right+"px").replaceAll("env(safe-area-inset-bottom)", "21px");
      for (const [name,html] of [["loading",loading],["order",shell]]) {
        await page.setContent('<style>'+style+'</style>'+html);
        const errors = await page.evaluate(({left,right,width,name}) => {
          const errors = [];
          const selectors = name === "loading" ? ".animate-pulse, .sticky" : "aside, header, main, nav a, main .sticky, main button";
          const elements = [...document.querySelectorAll(selectors)].filter(el => el.getBoundingClientRect().width > 0);
          if (!elements.length || document.documentElement.scrollWidth > width) errors.push("layout");
          for (const el of elements) {
            const rect = el.getBoundingClientRect();
            if (rect.left < left - 0.5 || rect.right > width-right+0.5) errors.push(el.tagName);
          }
          if (name === "order") {
            const footer = document.querySelector("main .sticky")!.getBoundingClientRect();
            const nav = document.querySelector("[data-bottom-bar]")!.getBoundingClientRect();
            if (!footer.width || footer.bottom > (nav.width ? nav.top : innerHeight)+0.5) errors.push("overlap");
            const buttons = [...document.querySelectorAll("main button")].filter(el => el.getBoundingClientRect().width > 0);
            if (!buttons.length || buttons.some(el => el.getBoundingClientRect().bottom > innerHeight-21)) errors.push("button");
          }
          return errors;
        }, {left,right,width,name});
        if (errors.length) failures.push([width,left,right,name,...errors].join(" "));
      }
    }
  } finally { await browser.close(); }
  assert.deepEqual(failures, []);
  console.log("12 layouts passed");
}
void checkInsets();
