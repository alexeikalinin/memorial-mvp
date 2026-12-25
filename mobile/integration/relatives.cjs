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
    await button(/^Семейное дерево$/).click();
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
    await button(/^Назад$/).click();
    await expect(button(/^Семейное дерево$/)).toBeVisible();
    console.log("Relatives passed: retry, pinch, zoom controls, groups, navigation, years, protected portrait and narrow widths");
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
