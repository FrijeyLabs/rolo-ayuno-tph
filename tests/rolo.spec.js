// @ts-check
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

const INDEX = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");

/* ------------------------------------------------------------------ *
 * Nada de fechas fijas: el rolo avanza y las pruebas tienen que seguir
 * valiendo mañana. Todo se calcula a partir de "hoy" en hora de RD,
 * que es la misma zona que usa el navegador en playwright.config.js.
 * ------------------------------------------------------------------ */
const HOY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(new Date());

function rango(ini, fin) {
  const out = [];
  const d = new Date(ini + "T12:00:00Z");
  const f = new Date(fin + "T12:00:00Z");
  while (d <= f) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

const INICIO = "2026-08-16";          // igual que CONFIG.INICIO en index.html
const SOLO_VISTA = ["2026-08-16"];    // igual que CONFIG.SOLO_VISTA: se ven, no se toman
const FIN = "2026-09-05";             // igual que CONFIG.FIN (y día de la conferencia)
const DIAS = rango(INICIO, FIN);

function menosDias(s, n) {
  const d = new Date(s + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

/* Variante de un rolo que ya arrancó, para lo que habla de "hoy" y de los
   días cerrados. Se calcula desde HOY, no con fechas fijas. */
const INICIO_ATRAS = menosDias(HOY, 10);
const EMPEZADO = [[`INICIO: "${INICIO}"`, `INICIO: "${INICIO_ATRAS}"`]];
const DIAS_LARGO = rango(INICIO_ATRAS, FIN);

const futuros = (l) => l.filter((d) => d >= HOY);
const pasados = (l) => l.filter((d) => d < HOY);

/* Dónde tiene que caer un divisor: en cada domingo que no abra un mes
   (ahí el título del mes ya hace de separación). */
function divisoresEsperados(dias) {
  return dias.filter((d, i) => {
    if (i === 0) return false;
    if (d.slice(0, 7) !== dias[i - 1].slice(0, 7)) return false;
    return new Date(d + "T12:00:00Z").getUTCDay() === 0;
  });
}

const tomable = (d) => !SOLO_VISTA.includes(d);

/* días libres que las pruebas van a tomar, siempre de hoy en adelante */
const L = futuros(DIAS).filter(tomable);
const [D1, D2, D3, D4, D5, D6, D7, D8, D9] = L;

const DOW = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio",
               "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
function etiqueta(s) {
  const d = new Date(s + "T12:00:00Z");
  return DOW[d.getUTCDay()] + " " + d.getUTCDate() + " de " + MESES[d.getUTCMonth()];
}

const dia = (d) => `#d-${d}`;

/* Para probar los días opacos hace falta un rolo que haya empezado antes.
   En vez de tocar el archivo, servimos una variante desde la prueba. */
function variante(cambios) {
  let html = INDEX;
  cambios.forEach(function (c) { html = html.replace(c[0], c[1]); });
  return html;
}

/* SIEMPRE se sirve la página con las credenciales en blanco. Así ninguna
   prueba puede escribir en la base de verdad por descuido; las que hablan
   con Supabase apuntan a un dominio de mentira y lo interceptan. */
const SIN_BASE = [
  [/SUPABASE_URL: "[^"]*"/, 'SUPABASE_URL: ""'],
  [/SUPABASE_ANON_KEY: "[^"]*"/, 'SUPABASE_ANON_KEY: ""']
];

async function abrir(page, cambios) {
  const html = variante(SIN_BASE.concat(cambios || []));
  await page.route(/127\.0\.0\.1:8788\/(index\.html)?$/, function (route) {
    return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: html });
  });
  await page.goto("/");
  await expect(page.locator(".day").first()).toBeVisible();
}

/* En celular los botones secundarios viven detrás de «Más opciones». */
async function accionSecundaria(page, sel) {
  const b = page.locator(sel);
  if (!(await b.isVisible())) await page.click("#btnMas");
  await b.click();
}

test.beforeAll(() => {
  if (!L.length) throw new Error("El rolo ya terminó: ajusta INICIO/FIN en index.html y en esta prueba.");
});

/* ------------------------------------------------------------------ *
 * 1. Lo que ve la persona al entrar
 * ------------------------------------------------------------------ */
test.describe("La página", () => {
  test("arma los días del rolo y agrupa por mes", async ({ page }) => {
    await abrir(page);
    await expect(page).toHaveTitle(/Rolo de Ayuno y Oración/);
    await expect(page.locator(".day")).toHaveCount(DIAS.length);
    await expect(page.locator(".month")).toHaveCount(2);
    await expect(page.locator(".month-head h2").first()).toHaveText("agosto 2026");
    await expect(page.locator(".lede")).toHaveText("Escoge el día y escribe tu nombre.");
    await expect(page.locator(".meta-strip")).toHaveCount(0); // sin la franja de fechas
  });

  test("avisa cuando todavía no hay base de datos conectada", async ({ page }) => {
    await abrir(page);
    await expect(page.locator("#aviso")).toBeVisible();
    await expect(page.locator("#aviso")).toContainText("Modo de prueba");
  });

  test("etiqueta el día de la conferencia", async ({ page }) => {
    await abrir(page);
    await expect(page.locator(`[data-badge-for="${FIN}"]`)).toHaveText("Conferencia");
  });

  test("marca el día de hoy cuando el rolo ya empezó", async ({ page }) => {
    await abrir(page, EMPEZADO);
    const hoy = page.locator(dia(HOY));
    await expect(hoy).toHaveClass(/is-hoy/);
    await expect(hoy.locator("[data-badge-for]")).toHaveText("Hoy");
  });

  test("no muestra ningún día fuera del rango", async ({ page }) => {
    await abrir(page);
    const dias = await page.locator(".day").evaluateAll((els) => els.map((e) => e.dataset.dia));
    expect(dias[0]).toBe(INICIO);
    expect(dias[dias.length - 1]).toBe(FIN);
    expect(dias.every((d) => d >= INICIO && d <= FIN)).toBe(true);
  });

  test("abre directo en el día de hoy, sin los días cerrados encima", async ({ page }) => {
    await abrir(page, EMPEZADO);
    await expect(page.locator(dia(HOY))).toBeInViewport();
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(100);

    /* la cabecera sigue ahí, a un dedo de distancia */
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.locator("header.masthead h1")).toBeInViewport();
  });

  test("si el rolo no ha empezado, abre por arriba", async ({ page }) => {
    /* un rolo que arranca hoy: no hay nada atrás que saltarse */
    await abrir(page, [[`INICIO: "${INICIO}"`, `INICIO: "${HOY}"`]]);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test("no hay desbordamiento horizontal", async ({ page }) => {
    await abrir(page);
    const [ancho, visible] = await page.evaluate(() => [
      document.documentElement.scrollWidth,
      document.documentElement.clientWidth
    ]);
    expect(ancho).toBeLessThanOrEqual(visible + 1);
  });
});

/* ------------------------------------------------------------------ *
 * 1c. El pie: llamada a WhatsApp y el arte
 * ------------------------------------------------------------------ */
test.describe("Pie", () => {
  test("el botón de WhatsApp no queda debajo de la barra fija", async ({ page }) => {
    await abrir(page);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(300);

    const [botonAbajo, barraArriba] = await page.evaluate(() => [
      document.querySelector(".wa").getBoundingClientRect().bottom,
      document.querySelector(".dock").getBoundingClientRect().top
    ]);
    expect(botonAbajo).toBeLessThan(barraArriba);

    /* y lo mismo con la letra chiquita del final */
    const finAbajo = await page.locator(".foot-fine").evaluate((el) => el.getBoundingClientRect().bottom);
    expect(finAbajo).toBeLessThan(barraArriba);

    /* y con días escogidos, que es cuando la barra crece */
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.click(`${dia(D1)} button.pick`);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(300);
    const [fin2, barra2] = await page.evaluate(() => [
      document.querySelector(".foot-fine").getBoundingClientRect().bottom,
      document.querySelector(".dock").getBoundingClientRect().top
    ]);
    expect(fin2).toBeLessThan(barra2);
  });

  test("lleva al WhatsApp del número de inscripción", async ({ page }) => {
    await abrir(page);
    const a = page.locator("#btnWhatsApp");
    const href = await a.getAttribute("href");
    expect(href).toContain("https://wa.me/18095746583");
    expect(decodeURIComponent(href)).toContain("Tiempo Para Hombres");
    await expect(a).toHaveAttribute("target", "_blank");
    await expect(a).toHaveAttribute("rel", /noopener/);
    await expect(a).toContainText("809-574-6583");
    await expect(a.locator("svg")).toBeVisible();      // el ícono
  });

  test("el arte se ve justo debajo, y no se descarga hasta hacer falta", async ({ page }) => {
    await abrir(page);
    const arte = page.locator("img.arte");
    await expect(arte).toHaveAttribute("src", "arte.jpg");
    await expect(arte).toHaveAttribute("loading", "lazy");
    await expect(arte).toHaveAttribute("alt", /Rey Matos/);

    /* va después del botón, no antes */
    const orden = await page.evaluate(() => {
      const b = document.querySelector(".wa"), i = document.querySelector("img.arte");
      return b.compareDocumentPosition(i) & Node.DOCUMENT_POSITION_FOLLOWING ? "después" : "antes";
    });
    expect(orden).toBe("después");

    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(arte).toBeVisible();
    const cargada = await arte.evaluate((el) => el.complete && el.naturalWidth > 0);
    expect(cargada).toBe(true);
  });

  test("al compartir el enlace sale el arte", async ({ page }) => {
    await abrir(page);
    const og = await page.evaluate(() => ({
      img: document.querySelector('meta[property="og:image"]')?.content,
      url: document.querySelector('meta[property="og:url"]')?.content
    }));
    expect(og.img).toMatch(/^https:\/\/.+\/arte\.jpg$/);
    expect(og.url).toMatch(/^https:\/\//);
  });
});

/* ------------------------------------------------------------------ *
 * 1b. Divisores de semana (la semana abre el domingo)
 * ------------------------------------------------------------------ */
test.describe("Semanas", () => {
  const ESPERADOS = divisoresEsperados(DIAS);

  test("hay un divisor por semana y cae en domingo", async ({ page }) => {
    await abrir(page);
    await expect(page.locator(".semana")).toHaveCount(ESPERADOS.length);

    /* cada divisor va justo antes de un domingo */
    const despues = await page.locator(".semana").evaluateAll((els) =>
      els.map((e) => (e.nextElementSibling ? e.nextElementSibling.dataset.dia : null))
    );
    expect(despues).toEqual(ESPERADOS);
    for (const d of despues) {
      expect(new Date(d + "T12:00:00Z").getUTCDay()).toBe(0); // domingo
    }
  });

  test("el divisor dice de qué semana se trata", async ({ page }) => {
    test.skip(!ESPERADOS.length, "este rolo no cruza ningún domingo");
    await abrir(page);
    const d = new Date(ESPERADOS[0] + "T12:00:00Z");
    await expect(page.locator(".semana").first()).toContainText(
      "Semana del " + d.getUTCDate() + " de " + MESES[d.getUTCMonth()]
    );
  });

  test("no se pega un divisor al título del mes", async ({ page }) => {
    await abrir(page);
    const pegados = await page.locator(".semana").evaluateAll(
      (els) => els.filter((e) => !e.previousElementSibling).length
    );
    expect(pegados).toBe(0);
  });

  test("un divisor sin días debajo se esconde", async ({ page }) => {
    const DOM = ESPERADOS.find((d) => d >= HOY);
    test.skip(!DOM, "ya no queda ningún domingo por delante");

    await abrir(page);
    await page.click(`${dia(DOM)} button.pick`);
    await page.click("#btnApuntar");
    await page.fill("#fNombre", "Micha Fernández");
    await page.click("#btnGuardar");

    await page.click('[data-view="mios"]');
    const vivos = page.locator(".semana:not(.is-hidden)");
    await expect(vivos).toHaveCount(1);
    await expect(vivos.first()).toContainText("Semana del " + Number(DOM.slice(8)));

    await page.click('[data-view="todos"]');
    await expect(page.locator(".semana:not(.is-hidden)")).toHaveCount(ESPERADOS.length);
  });
});

/* ------------------------------------------------------------------ *
 * 2. Días pasados (con un rolo que ya arrancó)
 * ------------------------------------------------------------------ */
test.describe("Días pasados", () => {
  const IDOS = pasados(DIAS_LARGO);
  const UNO = IDOS[Math.floor(IDOS.length / 2)];

  test("se ven opacos de verdad, no solo por clase", async ({ page }) => {
    await abrir(page, EMPEZADO);
    await expect(page.locator(".day.is-past")).toHaveCount(IDOS.length);

    const opacidad = await page.locator(dia(UNO)).evaluate((el) => Number(getComputedStyle(el).opacity));
    expect(opacidad).toBeLessThan(0.5);

    const hoyOpacidad = await page.locator(dia(HOY)).evaluate((el) => Number(getComputedStyle(el).opacity));
    expect(hoyOpacidad).toBe(1);
  });

  test("no se pueden tomar y ocupan menos", async ({ page }) => {
    await abrir(page, EMPEZADO);
    const pasado = page.locator(dia(UNO));
    await expect(pasado.locator("button.pick")).toHaveCount(0);
    await expect(pasado.locator("[data-badge-for]")).toHaveText("Pasó");
    await expect(pasado.locator(".who")).toContainText("Nadie tomó este día");

    /* una tarjeta cerrada es más baja que una que todavía se puede tomar */
    const alto = (s) => page.locator(dia(s)).evaluate((el) => el.getBoundingClientRect().height);
    expect(await alto(UNO)).toBeLessThan(await alto(D1));
  });

  test("quedan fuera de la vista «Sin nadie todavía»", async ({ page }) => {
    await abrir(page, EMPEZADO);
    await page.click('[data-view="vacios"]');
    const visibles = page.locator(".day:not(.is-hidden)");
    await expect(visibles).toHaveCount(futuros(DIAS_LARGO).filter(tomable).length);
    const dias = await visibles.evaluateAll((els) => els.map((e) => e.dataset.dia));
    expect(dias.every((d) => d >= HOY)).toBe(true);
  });
});

/* ------------------------------------------------------------------ *
 * 3. Apuntarse — el flujo completo
 * ------------------------------------------------------------------ */
test.describe("Apuntarse", () => {
  test("uno o varios días de una sola vez", async ({ page }) => {
    await abrir(page);
    await expect(page.locator("#btnApuntar")).toBeDisabled();

    await page.click(`${dia(D1)} button.pick`);
    await page.click(`${dia(D2)} button.pick`);
    await page.click(`${dia(D3)} button.pick`);

    await expect(page.locator("#dockStat")).toContainText("3 días escogidos");
    await expect(page.locator("#btnApuntar")).toHaveText("Aceptar");

    /* el aviso amarillo: todavía no se ha guardado nada */
    const aviso = page.locator("#dockStat.pendiente");
    await expect(aviso).toBeVisible();
    await expect(aviso).toContainText("toca Aceptar para guardar");
    const amarillo = await aviso.evaluate((el) => getComputedStyle(el).color);
    expect(amarillo).not.toBe(
      await page.locator(".lede").evaluate((el) => getComputedStyle(el).color)
    );

    /* se puede soltar uno antes de confirmar */
    await page.click(`${dia(D2)} button.pick`);
    await expect(page.locator(".day.is-sel")).toHaveCount(2);

    await page.click("#btnApuntar");
    await expect(page.locator("#sheet")).toHaveClass(/on/);
    await expect(page.locator("#chipsDias .chip-dia")).toHaveCount(2);
    await expect(page.locator("#chipsDias")).toContainText(etiqueta(D1));

    await page.fill("#fNombre", "  Juan   Pérez ");
    await page.fill("#fTel", "809-555-1234");
    await page.click("#btnGuardar");

    await expect(page.locator("#sheet")).not.toHaveClass(/on/);
    await expect(page.locator("#toast")).toContainText("apuntado en 2 días");

    const who = page.locator(`[data-who-for="${D1}"]`);
    await expect(who).toContainText("Juan Pérez");        // espacios normalizados
    await expect(who.locator(".name.yo")).toBeVisible();   // marcado como mío
    await expect(who.locator("button.x")).toBeVisible();   // con opción de quitar

    await expect(page.locator(dia(D1))).toHaveClass(/tiene/);
    await expect(page.locator("#gNum")).toHaveText("2");
    await expect(page.locator("#tPer")).toHaveText("2");
    await expect(page.locator("#vMios")).toHaveText("2");
    await expect(page.locator(".day.is-sel")).toHaveCount(0);
    /* guardado: se va el aviso amarillo */
    await expect(page.locator("#dockStat.pendiente")).toHaveCount(0);
  });

  test("varias personas en el mismo día", async ({ page }) => {
    await abrir(page);
    for (const nombre of ["Grego Reyes", "Adalberto Cruz", "Moshé Díaz"]) {
      await page.click(`${dia(D4)} button.pick`);
      await page.click("#btnApuntar");
      await page.fill("#fNombre", nombre);
      await page.click("#btnGuardar");
      await expect(page.locator("#sheet")).not.toHaveClass(/on/);
    }
    await expect(page.locator(`[data-who-for="${D4}"] .name`)).toHaveCount(3);
    await expect(page.locator("#tPer")).toHaveText("3");
    await expect(page.locator("#gNum")).toHaveText("1");
  });

  test("pide el nombre y no repite a la misma persona", async ({ page }) => {
    await abrir(page);
    await page.click(`${dia(D5)} button.pick`);
    await page.click("#btnApuntar");
    await page.click("#btnGuardar");
    await expect(page.locator("#fErr")).toContainText("Escribe tu nombre");

    await page.fill("#fNombre", "Ana Rodríguez");
    await page.click("#btnGuardar");
    await expect(page.locator("#sheet")).not.toHaveClass(/on/);

    await page.click(`${dia(D5)} button.pick`);
    await page.click("#btnApuntar");
    await expect(page.locator("#fNombre")).toHaveValue("Ana Rodríguez"); // recuerda el nombre
    await page.click("#btnGuardar");
    await expect(page.locator("#fErr")).toContainText("Ya estás apuntado");
  });

  test("no deja inyectar HTML en el nombre", async ({ page }) => {
    await abrir(page);
    await page.click(`${dia(D6)} button.pick`);
    await page.click("#btnApuntar");
    await page.fill("#fNombre", '<img src=x onerror=alert(1)>');
    await page.click("#btnGuardar");
    const who = page.locator(`[data-who-for="${D6}"]`);
    await expect(who.locator("img")).toHaveCount(0);
    await expect(who).toContainText("<img src=x");
  });

  test("Escape cierra el formulario", async ({ page }) => {
    await abrir(page);
    await page.click(`${dia(D7)} button.pick`);
    await page.click("#btnApuntar");
    await expect(page.locator("#sheet")).toHaveClass(/on/);
    await page.keyboard.press("Escape");
    await expect(page.locator("#sheet")).not.toHaveClass(/on/);
  });

  test("quitarse de un día", async ({ page }) => {
    await abrir(page);
    await page.click(`${dia(D8)} button.pick`);
    await page.click("#btnApuntar");
    await page.fill("#fNombre", "Maribel Peña");
    await page.click("#btnGuardar");
    await expect(page.locator("#gNum")).toHaveText("1");

    page.once("dialog", (d) => d.accept());
    await page.click(`[data-who-for="${D8}"] button.x`);
    await expect(page.locator(`[data-who-for="${D8}"]`)).toContainText("Nadie todavía");
    await expect(page.locator("#gNum")).toHaveText("0");
    await expect(page.locator("#vMios")).toHaveText("0");
  });
});

/* ------------------------------------------------------------------ *
 * 4. Moverse por la página
 * ------------------------------------------------------------------ */
test.describe("Navegación", () => {
  test("«Hoy» baja hasta la tarjeta y la resalta", async ({ page }) => {
    await abrir(page, EMPEZADO);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.click("#btnHoyDock");
    await expect(page.locator(dia(HOY))).toBeInViewport();
    await expect(page.locator(dia(HOY))).toHaveClass(/flash/);
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  });

  test("«Hoy» devuelve la vista completa antes de saltar", async ({ page }) => {
    await abrir(page, EMPEZADO);
    await page.click('[data-view="vacios"]');
    await page.click("#btnHoyDock");
    await expect(page.locator('[data-view="todos"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(dia(HOY))).toBeInViewport();
  });

  test("los filtros esconden y muestran días", async ({ page }) => {
    await abrir(page);
    await page.click(`${dia(D3)} button.pick`);
    await page.click("#btnApuntar");
    await page.fill("#fNombre", "Mildred Santos");
    await page.click("#btnGuardar");

    await page.click('[data-view="mios"]');
    await expect(page.locator(".day:not(.is-hidden)")).toHaveCount(1);

    await page.click('[data-view="vacios"]');
    await expect(page.locator(".day:not(.is-hidden)")).toHaveCount(L.length - 1);

    await page.click('[data-view="todos"]');
    await expect(page.locator(".day:not(.is-hidden)")).toHaveCount(DIAS.length);
  });

  test("saltar de mes", async ({ page, viewport }) => {
    test.skip(viewport.width < 900, "en celular el salto de mes no se muestra");
    await abrir(page);
    await page.click('[data-goto="m-2026-09"]');
    await expect(page.locator("#m-2026-09")).toBeInViewport();
  });

  test("el botón de tema dice a qué modo te lleva, y se acuerda", async ({ page }) => {
    await abrir(page);
    const btn = page.locator("#btnTema");
    await expect(btn).toHaveText("Modo Oscuro");   // las pruebas corren en claro

    const antes = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    await accionSecundaria(page, "#btnTema");
    await expect(btn).toHaveText("Modo Claro");
    const despues = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(despues).not.toBe(antes);

    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.locator("#btnTema")).toHaveText("Modo Claro");
  });
});

/* ------------------------------------------------------------------ *
 * 4b. La marca del día de hoy y el día que todavía no abre
 * ------------------------------------------------------------------ */
test.describe("Marca de hoy", () => {
  test("lleva la línea verde neón entrecortada, girando y suave", async ({ page }) => {
    await abrir(page, EMPEZADO);
    const aro = await page.locator(dia(HOY)).evaluate((el) => {
      const s = getComputedStyle(el, "::after");
      return {
        anim: s.animationName,
        veces: s.animationIterationCount,
        seg: parseFloat(s.animationDuration),
        ritmo: s.animationTimingFunction,
        fondo: s.backgroundImage,
        sombra: s.boxShadow
      };
    });
    expect(aro.anim).toBe("giro");
    expect(aro.veces).toBe("infinite");
    expect(aro.seg).toBeGreaterThan(1.5);          // suave, no frenética
    expect(aro.ritmo).toBe("linear");              // vuelta pareja
    expect(aro.fondo.split("linear-gradient").length - 1).toBe(4); // los 4 lados
    expect(aro.fondo).toMatch(/transparent|rgba\(0, 0, 0, 0\)/);   // entrecortada
    expect(aro.sombra).toBe("none");               // sin resplandor
  });

  test("solo la lleva el día de hoy", async ({ page }) => {
    await abrir(page, EMPEZADO);
    const conAro = await page.locator(".day").evaluateAll(
      (els) => els.filter((e) => getComputedStyle(e, "::after").animationName === "giro").length
    );
    expect(conAro).toBe(1);
  });
});

test.describe("Día en solo vista", () => {
  const V = SOLO_VISTA[0];

  test("se ve pero no se puede tomar", async ({ page }) => {
    test.skip(!V || V < INICIO || V > FIN, "no hay día en solo vista dentro del rolo");
    await abrir(page);
    const card = page.locator(dia(V));
    await expect(card).toHaveClass(/is-vista/);
    await expect(card.locator("button.pick")).toHaveCount(0);
    await expect(card).toContainText("Todavía no abre");
    await expect(card).not.toContainText("Nadie");   // ese día no dice «nadie todavía»
    await expect(card.locator(".nadie")).toHaveCount(0);

    await card.click();
    await expect(page.locator(".day.is-sel")).toHaveCount(0);
    await expect(page.locator("#btnApuntar")).toBeDisabled();
  });

  test("no cuenta en los totales del rolo", async ({ page }) => {
    test.skip(!V || V < INICIO || V > FIN, "no hay día en solo vista dentro del rolo");
    await abrir(page);
    const cuentan = DIAS.filter(tomable).length;
    await expect(page.locator("#gDen")).toHaveText(`/ ${cuentan} días cubiertos`);
    await expect(page.locator("#vTodos")).toHaveText(String(cuentan));
    await expect(page.locator(".day")).toHaveCount(DIAS.length); // pero sí se dibuja
  });

  test("queda fuera de «Sin nadie todavía»", async ({ page }) => {
    test.skip(!V || V < INICIO || V > FIN, "no hay día en solo vista dentro del rolo");
    await abrir(page);
    await page.click('[data-view="vacios"]');
    await expect(page.locator(dia(V))).toHaveClass(/is-hidden/);
  });
});

/* ------------------------------------------------------------------ *
 * 5. Diseño: cabecera corta y barra compacta en celular
 * ------------------------------------------------------------------ */
test.describe("Diseño", () => {
  test("escritorio: la barra lateral se ve completa", async ({ page, viewport }) => {
    test.skip(viewport.width < 900, "solo escritorio");
    await abrir(page);
    await expect(page.locator("#btnHoyRail")).toBeVisible();
    await expect(page.locator("#navMeses")).toBeVisible();
    await expect(page.locator("#btnActualizar")).toBeVisible(); // sin desplegar nada
    await expect(page.locator("#btnMas")).toBeHidden();
  });

  test("celular: la cabecera es corta y los días se ven enseguida", async ({ page, viewport }) => {
    test.skip(viewport.width >= 900, "solo celular");
    await abrir(page);

    const alto = await page.locator("header.masthead").evaluate((el) => el.getBoundingClientRect().height);
    expect(alto).toBeLessThan(200);

    await page.evaluate(() => window.scrollTo(0, 0));
    const arriba = await page.locator(".day").first().evaluate((el) => el.getBoundingClientRect().top);
    expect(arriba).toBeLessThan(470); // la primera tarjeta entra en la primera pantalla
  });

  test("celular: controles compactos, lo secundario detrás de «Más opciones»", async ({ page, viewport }) => {
    test.skip(viewport.width >= 900, "solo celular");
    await abrir(page);

    await expect(page.locator("#btnHoyRail")).toBeHidden();  // «Hoy» está en la barra de abajo
    await expect(page.locator("#navMeses")).toBeHidden();
    await expect(page.locator("#btnActualizar")).toBeHidden();
    await expect(page.locator("#btnCompartir")).toBeHidden();

    await page.click("#btnMas");
    await expect(page.locator("#btnActualizar")).toBeVisible();

    /* los tres filtros caben en una sola fila, sin cortarse */
    const chips = page.locator(".rail-group [data-view]");
    const filas = await chips.evaluateAll(
      (els) => new Set(els.map((e) => Math.round(e.getBoundingClientRect().top))).size
    );
    expect(filas).toBe(1);

    const [derecha, ancho] = await page.evaluate(() => {
      const els = [...document.querySelectorAll(".rail-group [data-view]")];
      const ultimo = els[els.length - 1].getBoundingClientRect();
      return [ultimo.right, document.documentElement.clientWidth];
    });
    expect(derecha).toBeLessThanOrEqual(ancho);
  });

  test("celular: dos columnas de días", async ({ page, viewport }) => {
    test.skip(viewport.width >= 900, "solo celular");
    await abrir(page);
    const cols = await page.locator(".days").first().evaluate(
      (el) => getComputedStyle(el).gridTemplateColumns.split(" ").length
    );
    expect(cols).toBe(2);
  });

  test("celular: la barra de abajo solo crece cuando hay días escogidos", async ({ page, viewport }) => {
    test.skip(viewport.width >= 900, "solo celular");
    await abrir(page);

    await expect(page.locator("#btnApuntar")).toBeHidden();
    const antes = await page.locator(".dock").evaluate((el) => el.getBoundingClientRect().height);
    expect(antes).toBeLessThan(100);

    await page.click(`${dia(D1)} button.pick`);
    await expect(page.locator("#btnApuntar")).toBeVisible();
    const despues = await page.locator(".dock").evaluate((el) => el.getBoundingClientRect().height);
    expect(despues).toBeGreaterThan(antes);
  });
});

/* ------------------------------------------------------------------ *
 * 6. Contra Supabase (API simulada a nivel de red)
 * ------------------------------------------------------------------ */
test.describe("Con Supabase", () => {
  const CONFIGURADO = [
    ['SUPABASE_URL: ""', 'SUPABASE_URL: "https://demo.supabase.co"'],
    ['SUPABASE_ANON_KEY: ""', 'SUPABASE_ANON_KEY: "clave-anon-demo"']
  ];

  async function conApi(page, filas) {
    const pedidos = [];
    await page.route("**/rest/v1/**", (route) => {
      const req = route.request();
      pedidos.push({ url: req.url(), metodo: req.method(), headers: req.headers(), cuerpo: req.postData() });
      if (req.url().includes("ayuno_publico")) {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(filas) });
      }
      if (req.url().includes("rpc/cancelar_registro")) {
        return route.fulfill({ status: 200, contentType: "application/json", body: "true" });
      }
      return route.fulfill({ status: 201, body: "" });
    });
    await abrir(page, CONFIGURADO);
    return pedidos;
  }

  test("lee la vista pública, nunca la tabla", async ({ page }) => {
    const pedidos = await conApi(page, [
      { id: "r1", dia: D2, nombre: "Mildred Santos" },
      { id: "r2", dia: D2, nombre: "Grego Reyes" },
      { id: "r3", dia: FIN, nombre: "Anabel M." }
    ]);

    await expect(page.locator(`[data-who-for="${D2}"] .name`)).toHaveCount(2);
    await expect(page.locator("#gNum")).toHaveText("2");
    await expect(page.locator("#aviso")).toBeHidden();

    const get = pedidos.find((p) => p.url.includes("ayuno_publico"));
    expect(get.url).toContain("select=id,dia,nombre");
    expect(get.headers["apikey"]).toBe("clave-anon-demo");
    expect(get.headers["authorization"]).toBe("Bearer clave-anon-demo");
    expect(pedidos.some((p) => /rest\/v1\/ayuno_registros\?/.test(p.url))).toBe(false);
  });

  test("manda un solo POST con todas las filas y el mismo token", async ({ page }) => {
    const pedidos = await conApi(page, []);
    await page.click(`${dia(D1)} button.pick`);
    await page.click(`${dia(D2)} button.pick`);
    await page.click("#btnApuntar");
    await page.fill("#fNombre", "Frank Núñez");
    await page.fill("#fTel", "809-574-6583");
    await page.click("#btnGuardar");
    await expect(page.locator("#sheet")).not.toHaveClass(/on/);

    const post = pedidos.filter((p) => p.metodo === "POST" && p.url.includes("ayuno_registros")).pop();
    expect(post).toBeTruthy();
    /* Exactamente esto. Con resolution=ignore-duplicates PostgREST convierte
       el insert en upsert y le pide permiso de lectura a anon — que no lo
       tiene — y la base contesta 401. Nos pasó contra la base de verdad. */
    expect(post.headers["prefer"]).toBe("return=minimal");

    const filas = JSON.parse(post.cuerpo);
    expect(filas).toHaveLength(2);
    expect(filas.map((f) => f.dia)).toEqual([D1, D2]);
    expect(filas[0].nombre).toBe("Frank Núñez");
    expect(filas[0].telefono).toBe("809-574-6583");
    expect(filas[0].id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(filas[0].token).toBe(filas[1].token);

    /* y vuelve a leer la lista para que se vea al instante */
    expect(pedidos.filter((p) => p.url.includes("ayuno_publico")).length).toBeGreaterThanOrEqual(2);
  });

  test("cancelar va por la función, con id y token", async ({ page }) => {
    const pedidos = await conApi(page, []);
    await page.click(`${dia(D9)} button.pick`);
    await page.click("#btnApuntar");
    await page.fill("#fNombre", "Gaby Ramírez");
    const guardado = page.waitForResponse((r) => r.url().includes("ayuno_publico"));
    await page.click("#btnGuardar");
    await guardado; /* espera la relectura que dispara el guardado */

    const post = pedidos.filter((p) => p.url.includes("ayuno_registros")).pop();
    const fila = JSON.parse(post.cuerpo)[0];

    /* ahora la lista simulada sí trae el registro */
    await page.unroute("**/rest/v1/**");
    const rpc = [];
    await page.route("**/rest/v1/**", (route) => {
      const req = route.request();
      if (req.url().includes("ayuno_publico")) {
        return route.fulfill({
          status: 200, contentType: "application/json",
          body: JSON.stringify([{ id: fila.id, dia: fila.dia, nombre: fila.nombre }])
        });
      }
      rpc.push(JSON.parse(req.postData()));
      return route.fulfill({ status: 200, contentType: "application/json", body: "true" });
    });
    const recarga = page.waitForResponse((r) => r.url().includes("ayuno_publico"));
    await accionSecundaria(page, "#btnActualizar");
    await recarga;
    await expect(page.locator(`[data-who-for="${D9}"] button.x`)).toBeVisible();

    page.once("dialog", (d) => d.accept());
    await page.click(`[data-who-for="${D9}"] button.x`);
    await expect.poll(() => rpc.length).toBeGreaterThan(0);
    expect(rpc[0].p_id).toBe(fila.id);
    expect(rpc[0].p_token).toBe(fila.token);
  });

  /* Regresión: antes, tocar «Actualizar» mientras había una lectura en
     camino descartaba la segunda en silencio y la pantalla se quedaba
     con datos viejos. Ahora las lecturas hacen fila. */
  test("dos actualizaciones seguidas no se pisan", async ({ page }) => {
    let n = 0;
    await page.route("**/rest/v1/**", async (route) => {
      if (!route.request().url().includes("ayuno_publico")) {
        return route.fulfill({ status: 201, body: "" });
      }
      n++;
      if (n === 2) await new Promise((r) => setTimeout(r, 500)); // la 2da se demora
      const cuerpo = n < 3 ? [] : [{ id: "x1", dia: D6, nombre: "Erick Batista" }];
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(cuerpo) });
    });
    await abrir(page, CONFIGURADO);

    await accionSecundaria(page, "#btnActualizar");
    await accionSecundaria(page, "#btnActualizar"); // encima de la anterior, todavía en vuelo

    await expect(page.locator(`[data-who-for="${D6}"]`)).toContainText("Erick Batista");
    expect(n).toBe(3);
  });

  test("avisa si la lectura falla", async ({ page }) => {
    await page.route("**/rest/v1/**", (route) =>
      route.fulfill({ status: 401, contentType: "application/json", body: '{"message":"Invalid API key"}' }));
    await abrir(page, CONFIGURADO);
    await expect(page.locator("#aviso")).toBeVisible();
    await expect(page.locator("#aviso")).toContainText("No se pudo leer la lista");
  });

  test("el error de duplicado se explica en cristiano", async ({ page }) => {
    await page.route("**/rest/v1/**", (route) => {
      if (route.request().url().includes("ayuno_publico")) {
        return route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
      }
      return route.fulfill({
        status: 409, contentType: "application/json",
        body: '{"code":"23505","message":"duplicate key value violates unique constraint \\"ayuno_unico_dia_persona\\""}'
      });
    });
    await abrir(page, CONFIGURADO);
    await page.click(`${dia(D1)} button.pick`);
    await page.click("#btnApuntar");
    await page.fill("#fNombre", "Popín");
    await page.click("#btnGuardar");
    await expect(page.locator("#fErr")).toContainText("ya está apuntado");
    await expect(page.locator("#fErr")).not.toContainText("duplicate key");
  });
});
