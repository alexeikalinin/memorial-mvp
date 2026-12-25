// Use a fresh kin_server.py and the same web export path as argv[2].
const { chromium, expect } = require("../../e2e/node_modules/@playwright/test");
(async () => {
  const browser = await chromium.launch();
  const api = "http://127.0.0.1:" + Number(process.env.KIN_QA_PORT || "18301");
  const btn = (p, name) =>
    p.getByRole("button", { name, exact: typeof name === "string" });
  const click = (p, name) => btn(p, name).click();
  const fill = (p, label, val) =>
    p.getByLabel(label, { exact: true }).fill(val);
  let a, b;
  async function open(email, width) {
    const p = await browser.newPage({ viewport: { width, height: 760 } });
    p.setDefaultTimeout(15000);
    await p.route("**/*", async (r) => {
      const url = new URL(r.request().url());
      if (url.origin !== "http://127.0.0.1:18301") return r.abort();
      return r.fulfill({
        response: await r.fetch({
          url: api + url.pathname + url.search,
          maxRedirects: 0,
        }),
      });
    });
    await p.route("http://127.0.0.1:18301/", (r) =>
      r.fulfill({
        path: require("node:path").resolve(process.argv[2], "index.html"),
      }),
    );
    p.on("pageerror", (e) => console.log(e.message.slice(0, 250)));
    p.on("response", (r) => {
      if (r.url().includes("/kin/"))
        console.log(width, r.url().split("/kin/")[1].split("?")[0], r.status());
    });
    await p.goto("http://127.0.0.1:18301");
    for (const label of ["Продолжить с Google", "Продолжить с Яндекс ID"]) {
      const provider = btn(p, label);
      await expect(provider).toBeVisible({timeout: 12000});
      await expect(provider).toHaveCSS("background-color", "rgb(0, 0, 0)");
      const bounds = await provider.boundingBox();
      expect(bounds.height).toBeGreaterThanOrEqual(48);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    }
    await fill(p, "Электронная почта", email);
    await fill(p, "Пароль", "MobileTest123!");
    await click(p, "Войти");
    await click(p, "Найти мемориал");
    return p;
  }
  try {
    a = await open("mobile-qa@example.com", 390);
    b = await open("kin2@example.com", 320);
    await click(a, "Назад");
    await click(a, /Тестовый Артём/);
    await click(a, "Управление страницей");
    await click(a, /^Голос/);
    await expect(btn(a,"Выбрать аудио или видео")).toBeVisible();
    await click(a, "Назад");
    await click(a, /Приватность страницы/);
    await click(a,"Закрытый в поиске");
    for (const name of ["Принимать запросы на просмотр", "Принимать запросы на родство", "Принимать воспоминания"]) {
      const box = a.getByRole("checkbox", {name,exact:true});
      if (!(await box.innerText()).includes("✓")) await box.click();
    }
    await fill(a, "Город рождения", "Минск");
    await click(a, "Сохранить настройки");
    await a.getByText("Настройки сохранены").waitFor();
    await click(a,"Посмотреть как посетитель");
    await a.getByText(/Страница закрыта/).first().waitFor();
    await click(a,"Назад");
    await click(a,/Центр обращений/);
    await fill(b,"Имя, номер, ссылка или код","https://vspomin.ai/app/m/1");
    await click(b,"Открыть мемориал");
    await expect(btn(b,"Запросить просмотр")).toBeVisible({timeout:12000});
    await click(b, "Назад");
    await click(b, "Назад");
    await click(b, "+ Создать страницу");
    await fill(b, "Фамилия", "Тестовый");
    await fill(b, "Имя", "Артем");
    await b.getByRole("checkbox",{name:"Без отчества"}).click();
    await fill(b, "Город или село рождения", "Минск");
    await fill(b, "Дата рождения, день", "01071945");
    await fill(b, "Дата ухода, день", "02122001");
    await click(b, "Создать страницу");
    await b.getByText("Такой мемориал уже есть").waitFor();
    await click(b, /Запросить доступ · Тестовый/);
    await expect(btn(b, "Отправить заявку")).toBeVisible();
    await click(b, "Назад");
    await click(b, "Найти мемориал");
    await fill(b, "Имя, номер, ссылка или код", "Артем");
    await click(b,"Уточнить годы и город");
    await fill(b, "Год рождения · необязательно", "1945");
    await fill(b, "Год ухода · необязательно", "2006");
    await b.getByRole("checkbox", { name: "Не помню точно год ухода" }).click();
    await fill(b, "Город рождения · необязательно", "минск");
    await click(b, "Найти мемориал");
    await expect(btn(b,"Запросить просмотр")).toBeVisible();
    await click(b, "Предложить воспоминание");
    await fill(b, "Ваше воспоминание", "Наш школьный праздник");
    await click(b, "Отправить на проверку");
    await b.getByText(/Воспоминание отправлено/).waitFor();
    await click(b, "Добавить в семейное дерево");
    await click(b, "Тестовая Зоя");
    await click(b, "Брат или сестра");
    await expect(btn(b,"Гость")).toHaveCount(0);
    await b.getByRole("checkbox",{name:"Также запросить просмотр"}).click();
    await expect(btn(b, "Отправить заявку")).toBeDisabled();
    await fill(b, "Сообщение семье · обязательно", "Синтетический тест");
    await click(b, "Отправить заявку");
    await b.getByText(/Заявка отправлена/).waitFor();
    await click(a,/^Уведомления/);
    await a.getByRole("checkbox",{name:"Требуют решения"}).click();
    await a.getByText("Новое воспоминание на проверку").waitFor();
    await a.getByText("Предложено родство").waitFor();
    await click(a,"Отметить показанные как прочитанные");
    await expect(btn(a,"Отметить показанные как прочитанные")).toHaveCount(0);
    await click(a,"Назад");
    await click(a, /Входящие/);
    await click(a, "Да");
    await click(a, "Подтвердить выбранное");
    await a.getByText("Родство подтверждено").waitFor();
    await click(b, /Исходящие/);
    await b.getByText("Родство подтверждено").waitFor();
    await expect(btn(b, "Открыть страницу")).toHaveCount(0);
    await a.getByText(/Наш школьный праздник/).waitFor();
    await click(a,"Отклонить");
    await click(a,"Подтвердить");
    await click(b,"Запросить просмотр");
    await click(a, /Входящие/);
    await click(a, "Только просмотр");
    await click(a, "Подтвердить выбранное");
    await a.getByText(/При рассмотрении/).waitFor();
    await click(b, /Исходящие/);
    await expect(btn(b, "Открыть страницу")).toBeVisible();
    await expect(btn(b, "Запросить просмотр")).toHaveCount(0);
    await click(b, "Открыть страницу");
    await b.getByText("Воспоминания", { exact: true }).first().waitFor();
    await click(b,/В избранное/);
    await expect(btn(b,/Убрать из избранного/)).toBeVisible();
    await click(a, "Назад");
    await click(a, "Назад");
    await click(a, "Поделиться");
    await a.getByText(/https:.*m\/1|http:.*m\/1/).first().waitFor();
    await expect(btn(a,"Скопировать ссылку")).toBeVisible();
    await expect(btn(a,"Скопировать номер")).toBeVisible();
    await click(a,"Назад");
    await click(a,"Назад");
    await click(a,"Открыть профиль");
    await click(a,/Уведомления и даты/);
    await fill(a,"Моя дата рождения, день","26111982");
    await click(a,/Тестовый Артём/);
    await click(a,"Сохранить настройки");
    await a.getByText("Настройки сохранены").waitFor();
    await click(a,"Назад");
    await click(a,/Помощь/);
    await click(a,/Что увидят/);
    await a.getByText(/Оба ведут/).waitFor();
    await click(a,"Назад");
    await click(a,/Аккаунт и подписка/);
    await a.getByText("Ваш тариф").waitFor();
    await click(a,/Удалить аккаунт/);
    await expect(btn(a,"Удалить аккаунт навсегда")).toBeDisabled();
    await fill(a,"Введите почту аккаунта","mobile-qa@example.com");
    await fill(a,"Напишите УДАЛИТЬ","УДАЛИТЬ");
    await expect(btn(a,"Удалить аккаунт навсегда")).toBeEnabled();
    const logo=a.waitForResponse(r=>r.url().includes("/logo-dark.")&&r.ok());
    await click(a,"Удалить аккаунт навсегда");
    await expect(btn(a,"Войти")).toBeVisible({timeout:12000});
    await (await logo).finished();
    console.log("PASS");
  } catch (e) {
    console.log(e.message.slice(0, 420));
    for (const p of [a, b])
      if (p) console.log((await p.locator("body").innerText()).slice(-800));
    process.exitCode = 1;
  } finally {
    await Promise.all([a,b].filter(Boolean).map(p=>p.waitForLoadState("networkidle")));
    await browser.close();
  }
})();
