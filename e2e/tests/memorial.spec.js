import { test, expect } from "@playwright/test";
import { registerUser, createMemorial, uniqueEmail, uniqueUsername } from "./helpers.js";

test.describe("Создание и управление мемориалами", () => {
  test.beforeEach(async ({ page }) => {
    await registerUser(page, {
      email: uniqueEmail(),
      username: uniqueUsername(),
      fullName: "Memorial Test User",
      password: "password123",
    });
  });

  test("2.1 Создать мемориал и увидеть на главной", async ({ page }) => {
    const { name } = await createMemorial(page, "Иван Петрович Иванов");
    await page.goto("/");
    // После перезагрузки: auth check (~3s) + загрузка списка (~3s)
    await expect(page.locator(`text=${name}`)).toBeVisible({ timeout: 15000 });
  });

  test("2.2 Добавить воспоминание через UI", async ({ page }) => {
    const { id } = await createMemorial(page, "Мемориал с воспоминанием");
    await page.goto(`/memorials/${id}`);

    const openTimeline = async () => {
      await page.locator('.memorial-shortcuts .memory-more > summary').click();
      await page.locator('[data-tour="tab-timeline"]').click();
    };
    await openTimeline();
    await expect(page.locator('.timeline-empty')).toBeVisible();
    await page.locator('[data-tour="tab-memories"]').click();
    await page.locator('[data-tour="memories-add"]').click();
    await page.fill('#content', "Он был замечательным человеком с добрым сердцем.");
    await page.locator('details:has(#title) summary').click();
    await page.fill('#title', "Тестовое воспоминание");
    await page.locator('form:has(#content) button[type="submit"]').click();
    await expect(page.locator('#content')).toBeHidden({ timeout: 20000 });
    await openTimeline();
    await expect(page.locator('.timeline-card-title')).toHaveText("Тестовое воспоминание");
    await page.reload();
    await page.locator('[data-tour="tab-memories"]').click();
    await expect(page.getByText("Тестовое воспоминание", {exact:true}).first()).toBeVisible({timeout:15000});
  });

  test("2.5 Отображение публичного мемориала /m/:id", async ({ page }) => {
    await page.goto("/memorials/new");
    await page.check('[name="voice_gender"][value="male"]');
    await page.fill('[name="surname"]', ("Публичный мемориал E2E").split(" ")[0]);
    await page.fill('[name="given_name"]', ("Публичный мемориал E2E").split(" ").slice(1).join(" "));
    await page.check('[name="no_patronymic"]');
    for (const select of await page.locator('.form-row select').all()) await select.selectOption('unknown');
    await page.fill('#birth_city', 'Минск');
    const publicCheckbox = page.locator('[name="is_public"]');
    await publicCheckbox.check();
    await page.click('button[type="submit"]');
    await page.waitForURL(/\/memorials\/\d+/, { timeout: 20000 });

    const url = page.url();
    const id = url.match(/\/memorials\/(\d+)/)?.[1];
    expect(id).toBeTruthy();

    await page.goto(`/m/${id}`);
    await expect(page.locator("text=Публичный мемориал E2E").first()).toBeVisible({ timeout: 15000 });
  });
});

test.describe("Публичная страница (анонимный доступ)", () => {
  test("8.1 Открыть /m/:id для публичного мемориала без авторизации", async ({ page, context }) => {
    await registerUser(page, {
      email: uniqueEmail(),
      username: uniqueUsername(),
      fullName: "Owner",
      password: "password123",
    });
    await page.goto("/memorials/new");
    await page.check('[name="voice_gender"][value="male"]');
    await page.fill('[name="surname"]', ("Открытый мемориал").split(" ")[0]);
    await page.fill('[name="given_name"]', ("Открытый мемориал").split(" ").slice(1).join(" "));
    await page.check('[name="no_patronymic"]');
    for (const select of await page.locator('.form-row select').all()) await select.selectOption('unknown');
    await page.fill('#birth_city', 'Минск');
    const publicCheckbox = page.locator('[name="is_public"]');
    await publicCheckbox.check();
    await page.click('button[type="submit"]');
    await page.waitForURL(/\/memorials\/\d+/, { timeout: 40000 });
    const id = page.url().match(/\/memorials\/(\d+)/)?.[1];

    const anonPage = await context.browser().newPage({locale:"ru-RU"});
    await anonPage.goto(new URL(`/m/${id}`, page.url()).href);
    // Ждём исчезновения загрузчика перед проверкой контента
    await anonPage.locator("text=Загрузка").waitFor({ state: 'hidden', timeout: 40000 }).catch(() => {});
    await expect(anonPage.locator("text=Открытый мемориал").first()).toBeVisible({ timeout: 40000 });
    await anonPage.close();
  });

  test("8.4 Приватный мемориал без авторизации — блок запроса доступа", async ({ page, context }) => {
    await registerUser(page, {
      email: uniqueEmail(),
      username: uniqueUsername(),
      fullName: "Owner2",
      password: "password123",
    });
    await page.goto("/memorials/new");
    await page.check('[name="voice_gender"][value="male"]');
    await page.fill('[name="surname"]', ("Приватный мемориал").split(" ")[0]);
    await page.fill('[name="given_name"]', ("Приватный мемориал").split(" ").slice(1).join(" "));
    await page.check('[name="no_patronymic"]');
    for (const select of await page.locator('.form-row select').all()) await select.selectOption('unknown');
    await page.fill('#birth_city', 'Минск');
    await page.click('button[type="submit"]');
    await page.waitForURL(/\/memorials\/\d+/, { timeout: 20000 });
    const id = page.url().match(/\/memorials\/(\d+)/)?.[1];

    const anonPage = await context.browser().newPage({locale:"ru-RU"});
    await anonPage.goto(new URL(`/m/${id}`, page.url()).href);
    await expect(anonPage.locator('.public-request-access')).toBeVisible();
    await expect(anonPage.getByText('Приватный мемориал')).toHaveCount(0);
    await anonPage.close();
  });
});

test.describe("Мобильная адаптация", () => {
  test("13.1 Главная страница на 375px — карточки в пределах экрана", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await registerUser(page, {
      email: uniqueEmail(),
      username: uniqueUsername(),
      fullName: "Mobile User",
      password: "password123",
    });
    await createMemorial(page, "Мобильный мемориал");
    await page.goto("/");
    // Ждём загрузки карточек
    await page.waitForTimeout(3000);

    const cards = page.locator(".memorial-card, [class*='card']");
    const count = await cards.count();
    for (let i = 0; i < count; i++) {
      const box = await cards.nth(i).boundingBox();
      if (box) {
        expect(box.x + box.width).toBeLessThanOrEqual(385);
      }
    }
  });

  test("13.5 Мобайл: создание мемориала на 375px", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await registerUser(page, {
      email: uniqueEmail(),
      username: uniqueUsername(),
      fullName: "Mobile Creator",
      password: "password123",
    });
    await page.goto("/memorials/new");
    await page.check('[name="voice_gender"][value="male"]');
    await page.fill('[name="surname"]', ("Мобильный новый").split(" ")[0]);
    await page.fill('[name="given_name"]', ("Мобильный новый").split(" ").slice(1).join(" "));
    await page.check('[name="no_patronymic"]');
    for (const select of await page.locator('.form-row select').all()) await select.selectOption('unknown');
    await page.fill('#birth_city', 'Минск');
    await page.click('button[type="submit"]');
    await page.waitForURL(/\/memorials\/\d+/, { timeout: 20000 });
    expect(page.url()).toMatch(/\/memorials\/\d+/);
  });

  test("13.6 Мобайл: публичная страница /m/:id на 375px", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await registerUser(page, {
      email: uniqueEmail(),
      username: uniqueUsername(),
      fullName: "Mobile Viewer",
      password: "password123",
    });
    await page.goto("/memorials/new");
    await page.check('[name="voice_gender"][value="male"]');
    await page.fill('[name="surname"]', ("Мобильный публичный").split(" ")[0]);
    await page.fill('[name="given_name"]', ("Мобильный публичный").split(" ").slice(1).join(" "));
    await page.check('[name="no_patronymic"]');
    for (const select of await page.locator('.form-row select').all()) await select.selectOption('unknown');
    await page.fill('#birth_city', 'Минск');
    const publicCheckbox = page.locator('[name="is_public"]');
    await publicCheckbox.check();
    await page.click('button[type="submit"]');
    await page.waitForURL(/\/memorials\/\d+/, { timeout: 20000 });
    const id = page.url().match(/\/memorials\/(\d+)/)?.[1];

    await page.goto(`/m/${id}`);
    await expect(page.locator("text=Мобильный публичный").first()).toBeVisible({ timeout: 15000 });

    const bodyWidth = await page.evaluate(() => document.body.scrollWidth);
    expect(bodyWidth).toBeLessThanOrEqual(390);
  });

  test("13.7 Мобайл: карточки мемориалов не выходят за ширину 375px", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await registerUser(page, {
      email: uniqueEmail(),
      username: uniqueUsername(),
      fullName: "Mobile User",
      password: "password123",
    });
    await createMemorial(page, "Мобильный мемориал");
    await page.goto("/");
    await page.waitForTimeout(3000);

    const cards = page.locator(".memorial-card, [class*='card']");
    const count = await cards.count();
    for (let i = 0; i < count; i++) {
      const box = await cards.nth(i).boundingBox();
      if (box) {
        expect(box.x + box.width).toBeLessThanOrEqual(385);
      }
    }
  });
});
