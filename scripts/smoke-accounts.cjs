// Run after building. Everything, including both account sessions, is disposable.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const { once } = require("node:events");
const fs = require("node:fs/promises");
const { createServer } = require("node:net");
const { tmpdir } = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright-core");
const { strFromU8, unzipSync } = require("fflate");

async function start(t, temp, root) {
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const { address, port } = socket.address();
  socket.close();
  await once(socket, "close");
  const origin = "http://" + address + ":" + port;
  const server = spawn(process.execPath, ["node_modules/.bin/react-router-serve", "build/server/index.js"], {
    env: {
      HOST: address, PORT: String(port), NODE_ENV: "production", DOS_ROOT: root,
      DOSBOX_ACCOUNT_DIR: path.join(temp, "private"), DOSBOX_PUBLIC_ORIGIN: origin,
      SESSION_SECRET: randomBytes(32).toString("hex"), DOSBOX_ADMIN_PASSWORD: randomBytes(24).toString("hex"),
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  t.after(() => { server.kill(); });
  await new Promise((resolve, reject) => {
    server.on("exit", code => reject(new Error("Server exited " + code)));
    server.on("error", reject);
    server.stdout.on("data", data => {
      if (data.toString().includes("[react-router-serve]")) resolve();
    });
  });
  return origin;
}

const button = (page, name) => page.getByRole("button", { name, exact: true });
const toolbar = "계정 및 동기화";
const user = "한글Player";
const password = randomBytes(20).toString("hex");

async function ready(page, signedIn) {
  await button(page, signedIn ? "계정에 저장" : "이 브라우저에 저장").waitFor();
  await page.locator('button[aria-label="디스크 이미지 관리"]:enabled').waitFor();
  await page.waitForFunction(() => document.querySelector("canvas")?.width > 400);
  assert.equal(await page.locator(".boot-overlay").count(), 0);
}

async function submit(page, name, endpoint, methods, expected) {
  const [response] = await Promise.all([
    page.waitForResponse(res =>
      new URL(res.url()).pathname === endpoint && methods.includes(res.request().method())),
    button(page, name).click(),
  ]);
  assert.equal(response.status(), expected, name + " returned " + response.status());
  return response;
}

async function account(page, action) {
  await button(page, toolbar).click();
  const signIn = action === "계정 만들기" || action === "로그인";
  if (action === "계정 삭제") await page.locator("summary", { hasText: "계정 삭제" }).click();
  if (signIn) await page.getByLabel("아이디", { exact: true }).fill(user);
  if (signIn || action === "계정 삭제") await page.getByLabel("비밀번호", { exact: true }).fill(password);
  await submit(page, action, "/api/account", ["POST"], 200);
  await ready(page, signIn);
  const session = await page.evaluate(async () => (await fetch("/api/account")).json());
  assert.deepEqual(session, { user: signIn ? user : null });
}

// The second machine must be able to use the first machine's file inside DOS.
// Reading the server alone would miss a broken restore at emulator startup.
async function copy(page, source, destination) {
  await page.bringToFront();
  await page.locator("canvas").focus();
  await page.keyboard.type("copy " + source + " " + destination, { delay: 75 });
  await page.keyboard.press("Enter", { delay: 75 });
  await page.waitForTimeout(800);
}

async function save(page, status = 204) {
  const result = await submit(page, "계정에 저장", "/api/account/save", ["PUT"], status);
  if (status === 204) assert.ok(result.headers().etag);
}

async function slot(page, expected = 200) {
  const snapshot = await page.evaluate(async () => {
    const response = await fetch("/api/account/save", { cache: "no-store" });
    if (!response.ok) return { status: response.status };
    const bytes = new Uint8Array(await response.arrayBuffer());
    return {
      status: response.status,
      owner: response.headers.get("X-Dosbox-Account"),
      tag: response.headers.get("ETag"),
      data: btoa(String.fromCharCode(...bytes)),
    };
  });
  assert.equal(snapshot.status, expected);
  if (expected !== 200) return;
  assert.equal(snapshot.owner, encodeURIComponent(user));
  assert.ok(snapshot.tag);
  const files = snapshot.data ? unzipSync(Buffer.from(snapshot.data, "base64")) : {};
  return {
    tag: snapshot.tag,
    empty: !snapshot.data,
    files: Object.fromEntries(Object.entries(files).filter(([name]) => !name.startsWith("."))
      .map(([name, bytes]) => [name.toUpperCase(), strFromU8(bytes).trim()])),
  };
}

test("syncs private DOS saves across devices, rejects conflicts, resets and revokes sessions", {
  timeout: 180000,
}, async t => {
  const temp = await fs.realpath(await fs.mkdtemp(path.join(tmpdir(), "dosbox-accounts-")));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  const root = path.join(temp, "dos");
  await fs.mkdir(root);
  const marker = randomBytes(8).toString("hex");
  await fs.writeFile(path.join(root, "BASE.DAT"), marker + "\r\n");
  const origin = await start(t, temp, root);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const errors = [];

  async function device() {
    const context = await browser.newContext();
    await context.route("**/*", route =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const page = await context.newPage();
    page.on("pageerror", error => errors.push(error.message));
    page.on("dialog", dialog => dialog.accept(dialog.type() === "prompt" ? password : undefined));
    page.on("request", request => {
      if (new URL(request.url()).pathname === "/api/save") errors.push("Unexpected administrator publish");
    });
    await page.goto(origin);
    await ready(page, false);
    await slot(page, 401);
    return page;
  }

  const first = await device();
  await account(first, "계정 만들기");
  assert.ok((await slot(first)).empty);
  await copy(first, "base.dat", "one.dat");
  await save(first);
  assert.deepEqual((await slot(first)).files, { "ONE.DAT": marker });

  const second = await device();
  await account(second, "로그인");
  await copy(second, "one.dat", "two.dat");
  await save(second);
  const latest = await slot(second);
  assert.deepEqual(latest.files, { "ONE.DAT": marker, "TWO.DAT": marker });

  await first.bringToFront();
  await first.evaluate(() => window.dispatchEvent(new Event("focus")));
  await first.getByText(/계정 저장 버전이 바뀌었습니다/).waitFor();
  await copy(first, "one.dat", "old.dat");
  await save(first, 412);
  await first.getByText(/다른 기기에서 저장했거나 계정이 바뀌었습니다/).waitFor();
  assert.deepEqual(await slot(second), latest, "Stale device overwrote the newer save");

  const sibling = await second.context().newPage();
  await sibling.goto(origin);
  await ready(sibling, true);
  // Hold a reset in flight while another tab signs out. The old machine
  // must close without waiting for a response or another focus event.
  const pendingReset = new Promise(resolve => {
    sibling.route("**/api/account/save", route => resolve(route), { times: 1 });
  });
  sibling.once("dialog", dialog => dialog.accept());
  await button(sibling, "계정 저장 초기화").click();
  const held = await pendingReset;
  assert.equal(held.request().method(), "DELETE");
  await second.bringToFront();
  await account(second, "로그아웃");
  await sibling.getByText(/로그인이 종료되었거나/).waitFor();
  await held.abort();
  assert.equal(await sibling.locator("canvas").count(), 0);
  assert.equal(await button(sibling, toolbar).count(), 0);
  await sibling.close();
  await second.bringToFront();
  assert.deepEqual((await slot(first)).files, latest.files);
  await slot(second, 401);
  await account(second, "로그인");
  assert.deepEqual((await slot(second)).files, latest.files);
  await submit(second, "계정 저장 초기화", "/api/account/save", ["DELETE", "PUT"], 204);
  await button(second, "계정 저장 초기화").waitFor({ state: "hidden" });
  await ready(second, true);
  assert.ok((await slot(second)).empty);
  assert.ok((await slot(first)).empty);

  await account(second, "계정 삭제");
  await slot(second, 401);
  await slot(first, 401);
  assert.deepEqual(await fs.readdir(root), ["BASE.DAT"]);
  assert.equal(await fs.readFile(path.join(root, "BASE.DAT"), "utf8"), marker + "\r\n");
  assert.deepEqual(errors, []);
});
