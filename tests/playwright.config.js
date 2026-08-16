// @ts-check
const { defineConfig, devices } = require("@playwright/test");

/**
 * La app es un solo archivo estático, así que las pruebas levantan un
 * servidor simple sobre la carpeta de arriba y usan el Chrome ya instalado
 * en la máquina (channel: "chrome"), sin descargar navegadores aparte.
 */
module.exports = defineConfig({
  testDir: ".",
  fullyParallel: true,
  reporter: [["list"]],
  outputDir: "resultados",

  use: {
    baseURL: "http://127.0.0.1:8788",
    channel: "chrome",
    locale: "es-DO",
    timezoneId: "America/Santo_Domingo",
    screenshot: "only-on-failure",
    trace: "retain-on-failure"
  },

  projects: [
    { name: "escritorio", use: { ...devices["Desktop Chrome"], channel: "chrome" } },
    { name: "celular", use: { ...devices["Pixel 7"], channel: "chrome", isMobile: false } }
  ],

  webServer: {
    command: "python3 -m http.server 8788 --bind 127.0.0.1 --directory ..",
    url: "http://127.0.0.1:8788/",
    reuseExistingServer: true,
    stdout: "ignore"
  }
});
