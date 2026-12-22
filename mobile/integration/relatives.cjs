// Run against the disposable readiness_server and Expo Web, never a production archive.
const { chromium, expect } = require("../../e2e/node_modules/@playwright/test");
(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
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
    await page.route("**/family/memorials/1/relationships", route => route.fulfill({ status: 503 }), { times: 1 });
    await button(/^Родные/).click();
    await expect(page.getByText("Здесь пока нет родных")).toHaveCount(0);
    await button(/^Повторить загрузку$/).click();
    await expect(page.getByText("Родители", { exact: true })).toBeVisible();
    await expect(button(/Соколов Константин Александрович.*Отец/).getByText("Соколов Константин Александрович", { exact: true })).toBeVisible();
    await button(/Соколов Константин Александрович.*Отец/).click();
    const response = page.waitForResponse(r => r.url().endsWith("/media/portrait/1/avatar.jpg"));
    await button(/^Родные/).click();
    await expect(page.getByText("Дети", { exact: true })).toBeVisible();
    await expect(button(/Соколова Александра.*Дочь.*1961.*2019/)).toBeVisible();
    expect((await response).status()).toBe(200);
    await expect(button(/Открыть семейное дерево на сайте/)).toBeVisible();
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
    await expect(button(/^Родные/)).toBeVisible();
    console.log("Relatives passed: retry, groups, navigation, years, protected portrait and narrow widths");
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
