// Run against the disposable readiness_server and Expo Web, never a production archive.
const { chromium, expect } = require("../../e2e/node_modules/@playwright/test");
(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ hasTouch: true, viewport: { width: 390, height: 844 } });
    page.setDefaultTimeout(30000);
    await page.route("**/api/v1/**", route => {
      const url = new URL(route.request().url());
      return ["127.0.0.1", "localhost"].includes(url.hostname) ? route.continue() : route.abort();
    });
    await page.goto("http://localhost:8081", { timeout: 90000 });
    await page.getByLabel("Электронная почта").fill("mobile-qa@example.com");
    await page.getByLabel("Пароль", { exact: true }).fill("MobileTest123!");
    const button = name => page.getByRole("button", { name });
    await button(/^Войти$/).click();
    await page.getByRole("button").filter({ hasText: "Соколова Александра" }).click();
    await page.route("**/family/memorials/1/full-tree?**", route => route.fulfill({ status: 503 }), { times: 1 });
    const portraits = [];
    page.on("response", r => {
      if (new URL(r.url()).pathname.endsWith("/media/portrait/1/avatar.jpg")) portraits.push(r.status());
    });
    await button(/^Семья$/).click();
    await expect(page.getByText("Здесь пока нет родных")).toHaveCount(0);
    await button(/^Обновить дерево$/).click();
    const board = page.getByTestId("tree-viewport");
    await board.scrollIntoViewIfNeeded();
    await expect(button(/дерево на сайте/)).toHaveCount(0);
    const reset = button(/Сбросить масштаб/);
    await button(/^Увеличить дерево$/).click();
    await expect(reset).toContainText("125%");
    await button(/^Уменьшить дерево$/).click();
    await expect(reset).toContainText("100%");
    const frame = await board.boundingBox();
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, points) => cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: points.map(([x, y], id) => ({ x: frame.x + x, y: frame.y + y, id })),
    });
    await touch("touchStart", [[100, 130], [200, 130]]);
    for (let d = 5; d <= 50; d += 5) {
      await touch("touchMove", [[100 - d, 130], [200 + d, 130]]);
      await page.waitForTimeout(35);
    }
    await touch("touchEnd", []);
    await expect(reset).toContainText("200%");
    await reset.click();
    await expect(reset).toContainText("100%");
    await button(/^Список$/).click();
    await expect(page.getByText("Поколение родителей", { exact: true })).toBeVisible();
    const parent = button(/Соколов Константин Александрович.*Отец/);
    await expect(parent.getByText("Соколов Константин Александрович", { exact: true })).toBeVisible();
    await parent.click();
    await expect(board).toBeVisible();
    await button(/^Список$/).click();
    await expect(page.getByText("Поколение детей", { exact: true })).toBeVisible();
    await expect(button(/Соколова Александра.*Дочь.*1961.*2019/)).toBeVisible();
    await expect.poll(() => portraits).toContain(200);
    const name = button(/Соколова Александра.*Дочь/).getByText("Соколова Александра Константиновна", { exact: true });
    await expect(name).toBeVisible();
    for (const width of [320, 390, 430]) {
      await page.setViewportSize({ width, height: 844 });
      await expect.poll(() => name.evaluate(node =>
        node.scrollWidth <= node.clientWidth && node.scrollHeight <= node.clientHeight &&
        node.clientHeight > parseFloat(getComputedStyle(node).lineHeight)
      )).toBe(true);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    // The global directory stays on the Memorials screen. The relative picker
    // starts in context, keeps a partially typed card and preselects kinship.
    await button(/^В центр · Соколова Александра/).click();
    await expect(button(/^Найти мемориал/)).toHaveCount(0);
    await button(/^Добавить родственника$/).click();
    await button(/^Брат или сестра$/).click();
    const cardName=page.getByLabel("Имя и фамилия",{exact:true});
    await cardName.fill("Александр");
    await button(/^Выбрать существующий мемориал$/).click();
    await button(/^Вернуться к карточке$/).click();
    await expect(cardName).toHaveValue("Александр");
    await button(/^Выбрать существующий мемориал$/).click();
    await page.getByRole("textbox",{name:"Имя, фамилия, год, ссылка или код",exact:true}).fill("3");
    await button(/^Открыть мемориал$/).click();
    await button(/^Добавить в семейное дерево$/).click();
    await expect(button(/^✓ Брат или сестра$/)).toBeVisible();
    await button(/^Связать страницы$/).click();
    await button(/^Вернуться в дерево$/).click();
    await expect(button(/^Добавить родственника$/)).toBeVisible();
    await button(/^Назад$/).click();
    await expect(button(/^Семья$/)).toBeVisible();
    console.log("Relatives passed: retry, pinch, zoom controls, groups, navigation, years, protected portrait, narrow widths and choosing a relative in context");
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
