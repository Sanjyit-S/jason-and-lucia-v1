const { app, BrowserWindow } = require("electron");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lucia-test-"));
app.setPath("userData", dir);
const { capture } = require("../main");
async function smoke() {
  const source = new BrowserWindow({ width: 920, height: 620, show: false });
  await source.loadURL(
    "data:text/html," +
      encodeURIComponent(
        '<title>Lucia synthetic editor</title><body style="font:26px Consolas;padding:30px"><pre>Traceback (most recent call last)\nFile "cart.py", line 24\nKeyError: price\npassword: SampleOnly123</pre>',
      ),
  );
  const hud = BrowserWindow.getAllWindows().find((win) => win !== source);
  const read = (code) => hud.webContents.executeJavaScript(code);
  const waitFor = async (code) => {
    for (let i = 0; i < 120; i++) {
      if (await read(code)) return;
      await delay(150);
    }
    throw Error("Timeout: " + (await read("document.body.innerText")));
  };
  await waitFor('document.querySelector("main.welcome")!==null');
  source.show();
  source.focus();
  await delay(600);
  console.log(source.getTitle(), source.getNativeWindowHandle().readInt32LE());
  await capture(false, null, source.getNativeWindowHandle().readUInt32LE());
  await delay(400);
  const result = await read("document.body.innerText");
  console.log(result);
  assert(!hud.isFocused(), "Overlay took focus");
  assert.match(result, /Diagnose/);
  assert.match(result, /redacted/);
  console.log("Preview:", dir);
  fs.writeFileSync(
    path.join(dir, "preview.png"),
    (await hud.webContents.capturePage()).toPNG(),
  );
  await read("window.lucia.perform('Inspect')");
  await waitFor('document.querySelector("main.inspect")!==null');
  assert.match(await read("document.body.innerText"), /price/i);
  await read("window.lucia.perform('Back')");
  await read("window.lucia.perform('History')");
  await waitFor('document.querySelector(".list button")!==null');
  const history = await read("document.body.innerText");
  assert.match(history, /price/i);
  assert.doesNotMatch(history, /SampleOnly/);
  await read("window.lucia.perform('Settings')");
  await delay(300);
  assert(await read('document.querySelector("form").offsetHeight>200'));
  await read("window.lucia.perform('Clear')");
  await waitFor('document.querySelector("main.review")!==null');
  await read("window.lucia.perform('Back')");
  await read("window.lucia.perform('History')");
  await waitFor('document.querySelector(".list button")!==null');
  await source.loadURL(
    "data:text/html," +
      encodeURIComponent(
        '<title>Lucia synthetic editor</title><body style="font:28px Arial;padding:30px">Gmail Inbox<br>Reply to message</body>',
      ),
  );
  await delay(400);
  await capture(false, null, source.getNativeWindowHandle().readUInt32LE());
  await waitFor('document.body.innerText.includes("Share KeyError")');
  console.log("Smoke passed");
}
app
  .whenReady()
  .then(smoke)
  .then(() => app.quit())
  .catch((e) => {
    console.error(e);
    app.quit();
    process.exitCode = 1;
  });
