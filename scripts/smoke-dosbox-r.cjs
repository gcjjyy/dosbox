// Production build + Chromium, using an isolated temporary C: and browser profile.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const fs = require("node:fs/promises");
const { createServer } = require("node:net");
const { tmpdir } = require("node:os");
const path = require("node:path");
const { once } = require("node:events");
const { chromium } = require("playwright-core");
const { strToU8, strFromU8, zipSync, unzipSync } = require("fflate");

async function start(t, root, password) {
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const { address, port } = socket.address();
  socket.close();
  await once(socket, "close");
  const origin = "http://" + address + ":" + port;
  const server = spawn(process.execPath, ["node_modules/.bin/react-router-serve", "build/server/index.js"], {
    env: {
      ...process.env, HOST: address, PORT: String(port), DOS_ROOT: root,
      SESSION_SECRET: randomBytes(32).toString("hex"), DOSBOX_ADMIN_PASSWORD: password,
      DOSBOX_PUBLIC_ORIGIN: origin, NODE_ENV: "production",
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  t.after(() => { server.kill(); });
  await new Promise((resolve, reject) => {
    server.on("exit", code => reject(new Error("Server exited " + code)));
    server.on("error", reject);
    server.stdout.on("data", chunk => {
      if (chunk.toString().includes("[react-router-serve]")) resolve();
    });
  });
  return origin;
}

test("migrates a guest save, auto-saves on change and publishes only with admin confirmation", {
  timeout: 120000,
}, async t => {
  const root = await fs.mkdtemp(path.join(tmpdir(), "dosbox-web-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const password = randomBytes(24).toString("hex");
  const origin = await start(t, root, password);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", err => errors.push(err.message));
  page.on("request", req => {
    if (new URL(req.url()).pathname === "/dos.zip") errors.push("Requested drive archive");
  });
  await page.route("https://**/*", route => route.abort());
  const save = zipSync({ "GUEST.DAT": strToU8("legacy\r\n") });
  await page.addInitScript(data => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "yes");
    localStorage.setItem("dosbox-user-state", data);
  }, Buffer.from(save).toString("base64"));
  const ready = async () => {
    await page.locator('button[aria-label="디스크 이미지 관리"]:enabled').waitFor();
    await page.waitForFunction(() => document.querySelector("canvas")?.width > 400);
    assert.equal(await page.title(), "DOSBOX-R");
    assert.equal(await page.locator(".boot-overlay").count(), 0);
    await page.locator("canvas").focus();
  };
  const button = name => page.getByRole("button", { name, exact: true });
  const copy = async (src, dest) => {
    await page.locator("canvas").focus();
    await page.keyboard.type("copy " + src + " " + dest, { delay: 75 });
    await page.keyboard.press("Enter", { delay: 75 });
    await page.waitForTimeout(800);
  };
  const savedFile = async name => {
    for (let i = 0; i < 40; i++) {
      const base64 = await page.evaluate(async () => {
        const key = "dosbox-user-state";
        return new Promise((resolve, reject) => {
          const db = indexedDB.open(key, 1);
          db.onerror = () => reject(db.error);
          db.onsuccess = () => {
            const read = db.result.transaction("saves").objectStore("saves").get(key);
            read.onsuccess = () => resolve(read.result && btoa(String.fromCharCode(...read.result)));
            read.onerror = () => reject(read.error);
            db.result.close();
          };
        });
      });
      if (base64) {
        const files = unzipSync(Buffer.from(base64, "base64"));
        const entry = Object.keys(files).find(key => key.toUpperCase() === name);
        if (entry) return strFromU8(files[entry]).trim();
      }
      await page.waitForTimeout(250);
    }
    assert.fail("Missing saved " + name);
  };

  await page.goto(origin);
  await ready();
  assert.equal(await page.evaluate(async () =>
    (await document.fonts.load('12px "DOSBox UI KR"', "설정")).length), 1);
  await copy("guest.dat", "manual.dat");
  await button("이 브라우저에 저장").click();
  await page.getByText(/저장됨/).waitFor();
  assert.equal(await savedFile("MANUAL.DAT"), "legacy");
  assert.equal(await page.evaluate(() => localStorage.getItem("dosbox-user-state")), null);

  await page.reload();
  await ready();
  await button("설정 열기").click();
  await button("목록 새로고침").click();
  await page.getByText(/DOS에서 폴더를 다시 열면/).waitFor();
  await button("켬").click();
  await button("닫기").click();
  await copy("manual.dat", "auto.dat");
  assert.equal(await savedFile("AUTO.DAT"), "legacy");
  assert.deepEqual(await fs.readdir(root), []);

  await button("관리자 로그인").click();
  await page.getByPlaceholder("비밀번호").fill(password);
  await Promise.all([page.waitForNavigation(), button("로그인").click()]);
  await ready();
  const publish = async accept => {
    const dialog = page.waitForEvent("dialog");
    const click = button("서버에 저장").click();
    const confirmation = await dialog;
    assert.match(confirmation.message(), /공용 드라이브/);
    if (accept) await confirmation.accept();
    else await confirmation.dismiss();
    await click;
  };
  await publish(false);
  assert.deepEqual(await fs.readdir(root), []);
  const published = page.waitForResponse(res => res.url() === origin + "/api/save");
  await publish(true);
  const response = await published;
  assert.equal(response.status(), 200);
  assert.deepEqual((await response.json()).failed, []);
  const names = await fs.readdir(root);
  assert.deepEqual(names.map(name => name.toUpperCase()).sort(), ["AUTO.DAT", "GUEST.DAT", "MANUAL.DAT"]);
  for (const name of names) assert.equal((await fs.readFile(path.join(root, name), "utf8")).trim(), "legacy");
  assert.deepEqual(errors, []);
});
