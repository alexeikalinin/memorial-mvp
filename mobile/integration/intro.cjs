// Use a disposable preview_server.py and an Expo Web export targeting that loopback API.
// node integration/intro.cjs <web export directory> [preview port]
const path = require("node:path");
const { chromium, expect } = require("../../e2e/node_modules/@playwright/test");
const root = path.resolve(process.argv[2]);
const origin = "http://127.0.0.1:" + Number(process.argv[3] || 8000);
const username = "intro" + Date.now();

(async () => {
  const browser = await chromium.launch();
  async function login(register, legacy = false) {
    const p = await browser.newPage({ viewport: { width: 375, height: 760 }, reducedMotion: "reduce" });
    await p.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname.startsWith("/api/v1/")) return route.continue();
      const file = path.resolve(root, "." + decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname));
      return file.startsWith(root + path.sep) ? route.fulfill({ path: file }) : route.abort();
    });
    if (legacy) {
      await p.route("**/auth/login", async route => {
        const response = await route.fetch();
        const json = await response.json();
        delete json.user.intro_seen;
        await route.fulfill({ response, json });
      });
      await p.route("**/hub/favorites", route => route.fulfill({ status: 404, json: {} }));
    }
    await p.goto(origin);
    const button = name => p.getByRole("button", { name, exact: true });
    const field = name => p.getByLabel(name, { exact: true });
    if (register) {
      await button("Создать аккаунт").click();
      await field("Имя пользователя").fill(username);
    }
    await field("Электронная почта").fill(username + "@example.com");
    await field("Пароль").fill("IntroTest123!");
    await button(register ? "Создать аккаунт" : "Войти").click();
    return { p, button, search: field("Имя, фамилия, год, ссылка или код") };
  }
  try {
    const { p, button, search } = await login(true);
    await expect(button("Начать")).toBeVisible();
    await expect(search).toHaveCount(0);
    await button("Начать").click();
    for (let i = 1; i < 7; i++) await button("Далее").click();
    const saved = p.waitForResponse(r => r.url().endsWith("/auth/me/intro-seen") && r.request().method() === "POST");
    await button("Создать страницу").click();
    await expect(p.getByText("Новая страница", { exact: true })).toBeVisible();
    expect((await saved).status()).toBe(200);
    await button("Назад").click();
    await expect(button("Создать первый мемориал")).toBeVisible();
    await button("Смотреть знакомство").click();
    await button("Закрыть").click();
    await expect(search).toHaveCount(1);
    await p.close();

    // A second browser context has neither a token nor a local completion marker.
    const next = await login(false);
    await expect(next.search).toBeVisible();
    await expect(next.button("Начать")).toHaveCount(0);
    await next.button("Смотреть знакомство").click();
    await next.button("Пропустить").click();
    await expect(next.p.getByText("Новая страница", { exact: true })).toBeVisible();
    const old = await login(false, true);
    await expect(old.search).toBeVisible();
    await expect(old.button("Начать")).toHaveCount(0);
    console.log("Intro, creation, replay, cross-device return, skip and older API passed");
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
