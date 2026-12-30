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
  const savedFile = async (name, binary = false) => {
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
        if (entry) return binary ? Buffer.from(files[entry]) : strFromU8(files[entry]).trim();
      }
      await page.waitForTimeout(250);
    }
    assert.fail("Missing saved " + name);
  };

  // Change a preference after the worker has boot options but before
  // the WASM can accept commands. It must be delivered when ready.
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message, ...rest) {
      if (message?.type === "boot") window.bootConfig = message.config;
      if (message?.type === "page") window.requestedPage = message.value;
      return send.call(this, message, ...rest);
    };
  });
  let releaseWasm;
  const gate = new Promise(resolve => { releaseWasm = resolve; });
  await page.route("**/*.wasm*", async route => {
    await gate;
    await route.continue();
  }, { times: 1 });
  const loading = page.waitForRequest(request => new URL(request.url()).pathname.endsWith(".wasm"));
  await page.goto(origin);
  await loading;
  await button("설정 열기").click();
  await button("영문 437").click();
  await button("닫기").click();
  releaseWasm();
  await ready();
  await page.waitForFunction(() => window.requestedPage === 437);
  const audio = page.locator("header [data-dos-audio-unlock]");
  await audio.waitFor();
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 720 });
    assert.ok(await audio.evaluate(button => {
      const bounds = button.getBoundingClientRect();
      const screen = document.querySelector("canvas").getBoundingClientRect();
      return bounds.bottom <= screen.top && document.body.scrollWidth <= innerWidth;
    }), "Audio prompt overlaps DOS or the toolbar overflows at " + width);
  }
  await button("설정 열기").click();
  await button("한글 949").click();
  await button("닫기").click();
  await page.waitForFunction(() => window.requestedPage === 949);
  await audio.click();
  await audio.waitFor({ state: "hidden", timeout: 10000 });
  await page.evaluate(() => { window.requestedPage = null; });
  await button("설정 열기").click();
  await button("한글 949").click();
  const volume = page.getByRole("slider", { name: "음량" });
  const buffer = page.getByLabel("소리 버퍼", { exact: true });
  assert.equal(await buffer.inputValue(), "25");
  await buffer.selectOption("75");
  assert.match(await page.evaluate(() => window.bootConfig), /prebuffer=25/);
  await volume.press("Home");
  await volume.press("ArrowRight");
  await page.locator("details.opt-extra summary").click();
  await page.getByLabel("게임패드", { exact: true }).selectOption("4axis_2");
  await page.getByRole("checkbox", { name: "버튼 자동 연사" }).check();
  assert.doesNotMatch(await page.evaluate(() => window.bootConfig), /joysticktype=4axis_2/);
  await button("닫기").click();
  await page.waitForFunction(() => window.requestedPage === 949);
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
  assert.equal(await volume.inputValue(), "1");
  assert.equal(await buffer.inputValue(), "75");
  assert.match(await page.evaluate(() => window.bootConfig), /prebuffer=75/);
  assert.match(await page.evaluate(() => window.bootConfig), /joysticktype=4axis_2\nautofire=true/);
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
  // The Korean input dialog commits text without Enter. A physical
  // Return immediately after submit must not truncate the queued filename.
  await button("DOS 문자 입력").click();
  await page.getByLabel("DOS에 보낼 글자").fill("echo 한글똠힣>한글.txt");
  await button("보내기").click();
  await page.locator("canvas").focus();
  await page.keyboard.press("Enter");
  const hangul = await savedFile("한글.TXT", true);
  assert.equal(hangul.toString("hex"), "c7d1b1db8c63c6520d0a");
  assert.deepEqual(await fs.readdir(root), names, "guest writes leaked into the shared drive");

  await page.keyboard.press("Control+F12");
  // The first row in Display is the live display ratio. The host starts
  // with a 640x480 preset. 5:4 should fit inside it at 600x480.
  for (const key of ["Tab", "Tab", "Tab", "ArrowRight", "ArrowRight"]) {
    await page.keyboard.press(key);
  }
  await page.waitForFunction(() => {
    const { width, height } = document.querySelector("canvas").getBoundingClientRect();
    return Math.abs(width / height - 1.25) < 0.01;
  }, null, { timeout: 5000 });
  const download = page.waitForEvent("download", { timeout: 10000 });
  await page.keyboard.press("F2");
  const file = await download;
  assert.equal(file.suggestedFilename(), "DOSBOX-R.conf");
  const config = await fs.readFile(await file.path(), "utf8");
  assert.match(config, /\[emulator\]/i);
  assert.match(config, /aspect\s*=\s*5:4/i);
  await page.keyboard.press("Escape");
  assert.deepEqual(errors, []);
});
