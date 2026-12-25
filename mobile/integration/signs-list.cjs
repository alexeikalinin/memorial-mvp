// Run with the local preview_server.py fixture and Expo Web, never a production account.
const { chromium, expect } = require("../../e2e/node_modules/@playwright/test");
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const button = name => p.getByRole("button", {name,exact:true}).last();
  const items = Array.from({length:50},(_,i) => ({
    id:i+1, kind:i%2?"flowers":"candle", variant:i%2?"roses":"lantern", flower_color:i%2?"pink":undefined,
    display_name:"Гость "+(i+1),comment:"Светлая память.",created_at:new Date().toISOString(),
    expires_at:new Date(Date.now()+3600000).toISOString(),
  }));
  let journals = 0;
  await p.route("**/api/v1/**",route => {
    const url = new URL(route.request().url());
    if (!["127.0.0.1","localhost"].includes(url.hostname)) return route.abort();
    if (url.pathname.endsWith("/signs/journal")) {
      journals++;
      const archived = { ...items[0], id:51, display_name:"Гость 51", expires_at:new Date(Date.now()-10000).toISOString() };
      return route.fulfill({ json:{items:[...items,archived],total:51} });
    }
    if (url.pathname.endsWith("/signs")) return route.fulfill({json:{items,candle_lit:true}});
    return route.continue();
  });
  const errors = [];
  p.on("pageerror", e => errors.push(e.message));
  try {
    await p.goto("http://127.0.0.1:8081", {timeout:120000});
    await p.getByLabel("Электронная почта").fill("mobile-qa@example.com", {timeout:120000});
    await p.getByLabel("Пароль",{exact:true}).fill(process.env.QA_PASSWORD || "MobileTest123!");
    await button("Войти").click();
    await p.getByRole("button").filter({hasText:"Анна Соколова"}).first().click();
    await expect(button("Кто оставил знаки · 50")).toBeVisible({timeout:15000});
    await expect(p.getByText("Кто оставил знаки · 50",{exact:true})).toHaveCount(0);
    await expect(p.getByText("Журнал за всё время",{exact:true})).toHaveCount(0);
    for (const [label, expected] of [["Кто оставил знаки · 50",0],["За всё время",1]]) {
      await button(label).click();
      const first=p.getByText("Гость 1",{exact:true}).last();
      await expect(first).toBeVisible({timeout:15000});
      expect(journals).toBe(expected);
      await p.waitForTimeout(500);
      if (process.env.SHOTS) await p.screenshot({path:process.env.SHOTS+"/signs"+expected+".png"});
      const scroller = await first.evaluateHandle(node => {
        for(let el=node; el; el=el.parentElement) {
          if (el.scrollHeight>el.clientHeight+30 && ["auto","scroll"].includes(getComputedStyle(el).overflowY)) {
            return el;
          }
        }
        throw Error("No scrollable list");
      });
      const last=p.getByText(expected ? "Гость 51" : "Гость 50",{exact:true});
      await expect(async () => {
        await scroller.evaluate(el=>el.scrollTop=el.scrollHeight);
        await expect(last).toBeInViewport({timeout:500});
      }).toPass({timeout:10000});
      await expect(button("Закрыть")).toBeInViewport();
      await expect(button("За всё время")).toBeInViewport();
    }
    await button("За всё время").click();
    await expect(p.getByText("За сутки · 50",{exact:true})).toBeVisible();
    await expect(p.getByText("Гость 51",{exact:true})).toHaveCount(0);
    expect(journals).toBe(1);
    await button("Закрыть").click();
    await expect(button("Закрыть")).toHaveCount(0);
    expect(errors).toEqual([]);
    console.log("PASS 50 active signs, private journal, scroll to last guest and close");
  } catch(e) {
    if(process.env.SHOTS) await p.screenshot({path:process.env.SHOTS+"/sign-failure.png"});
    console.error((await p.locator("body").innerText()).slice(-400));throw e;
  } finally {await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
