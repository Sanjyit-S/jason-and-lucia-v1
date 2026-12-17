const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  screen,
  clipboard,
  globalShortcut,
  nativeImage,
  ipcMain,
  safeStorage,
  dialog,
} = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { randomUUID } = require("node:crypto");
const brain = require("./brain");
const tools = require("./tools");
const bridge = require("./bridge");
app.setName("Lucia");
if (!app.requestSingleInstanceLock()) app.quit();
else
  app
    .whenReady()
    .then(start)
    .catch((error) => {
      dialog.showErrorBox("Lucia", error.message);
      app.quit();
    });

let narrator;
let hud,
  tray,
  desktop,
  voice,
  snip,
  source,
  current,
  preview,
  controller,
  anchor,
  storage;
let quitting = false,
  writing = false,
  recording = false;
const session = Date.now();
const pins = new Set();
const clipUndo = new Map();
let db = {
  items: [],
  audit: [],
  settings: { profile: {}, block: [], speak: true, glass: "frosted" },
};
function save() {
  const tmp = storage + ".tmp";
  fs.writeFileSync(tmp, safeStorage.encryptString(JSON.stringify(db)));
  fs.renameSync(tmp, storage);
}
function log(action, undo) {
  const entry = { id: randomUUID(), time: Date.now(), action, undo };
  db.audit.unshift(entry);
  db.audit = db.audit.slice(0, 500);
  save();
  return entry;
}
function settings() {
  const { key, ...rest } = db.settings;
  return { ...rest, configured: !!(key || process.env.COMPOSIO_API_KEY) };
}
async function windowFor(kind, bounds) {
  const win = new BrowserWindow({
    ...bounds,
    show: false,
    transparent: true,
    frame: false,
    focusable: false,
    resizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  win.setAlwaysOnTop(true, "floating");
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  await win.loadFile(path.join(__dirname, "index.html"), { query: { kind } });
  return win;
}
function send(data) {
  if (hud && !hud.isDestroyed())
    hud.webContents.send("view", { ...data, glass: db.settings.glass });
}
function position(height = 150) {
  const point = anchor || screen.getCursorScreenPoint();
  const work = screen.getDisplayNearestPoint(point).workArea;
  const width = Math.min(516, work.width);
  height = Math.min(work.height, Math.ceil(height));
  const x = Math.max(
    work.x,
    Math.min(point.x + 15, work.x + work.width - width),
  );
  const y = Math.max(
    work.y,
    Math.min(point.y + 14, work.y + work.height - height),
  );
  hud.setBounds({ x, y, width, height });
}
function open(view, focus = false) {
  hud.setFocusable(focus);
  position();
  send(view);
  if (focus) {
    hud.show();
    hud.focus();
  } else hud.showInactive();
  if (!globalShortcut.isRegistered("Escape"))
    globalShortcut.register("Escape", dismiss);
}
function dismiss() {
  controller?.abort();
  narrator?.stdin.write('""\n');
  preview = null;
  if (snip && !snip.isDestroyed()) snip.close();
  hud.hide();
  hud.setFocusable(false);
  globalShortcut.unregister("Escape");
  if (recording) restartVoice();
  else voice.run("stop").catch(() => {});
}
function loadNarrator() {
  const python = path.join(__dirname, ".venv", "Scripts", "python.exe");
  if (
    !fs.existsSync(python) ||
    !fs.existsSync(path.join(__dirname, "models", "kokoro.onnx"))
  )
    return;
  const { SystemRoot, PATH, TEMP, TMP, USERPROFILE, LOCALAPPDATA, APPDATA } =
    process.env;
  narrator = require("node:child_process").spawn(
    python,
    ["-X", "utf8", path.join(__dirname, "voice.py")],
    {
      windowsHide: true,
      env: { SystemRoot, PATH, TEMP, TMP, USERPROFILE, LOCALAPPDATA, APPDATA },
    },
  );
  narrator.on("exit", () => {
    narrator = null;
  });
  narrator.on("error", () => {
    narrator = null;
  });
  narrator.stdin.on("error", () => {});
  narrator.stdout.on("data", () =>
    console.error("Lucia speech generation failed."),
  );
  narrator.stderr.resume();
}
function restartVoice() {
  voice?.stop();
  recording = false;
  voice = bridge(true, () => {});
}
function errorView(error) {
  if (!quitting)
    open({
      mode: "error",
      text: error.message || "Unable to complete this action.",
    });
}
function begin() {
  narrator?.stdin.write('""\n');
  controller?.abort();
  controller = new AbortController();
  preview = null;
  return controller.signal;
}
function showCapture() {
  if (!current) return open({ mode: "welcome" });
  open({ mode: "capture", item: current });
}
function targetData() {
  if (!source || source.id !== current?.id)
    throw Error("Recapture the active window first.");
  return {
    handle: source.handle,
    stamp: source.stamp,
    block: db.settings.block,
  };
}
async function listen(signal) {
  recording = true;
  try {
    const result = await voice.run("listen");
    signal.throwIfAborted();
    return result.toLowerCase();
  } finally {
    if (!signal.aborted) recording = false;
  }
}
function speak(text) {
  if (!db.settings.speak) return;
  const phrase = text.replace(/[*#_]/g, "").slice(0, 350);
  if (narrator) narrator.stdin.write(JSON.stringify(phrase) + "\n");
  else voice.run("speak", { text: phrase }).catch(() => {});
}
async function capture(hold = false, area = null, expectedHandle = null) {
  if (writing || recording || snip) return;
  if (
    expectedHandle &&
    [hud, ...pins].some(
      (win) => win.getNativeWindowHandle().readUInt32LE() === expectedHandle,
    )
  )
    return;
  const signal = begin();
  const request = area
    ? { ...targetData(), area }
    : { handle: expectedHandle, block: db.settings.block };
  source = current = null;
  anchor = screen.getCursorScreenPoint();
  open({ mode: "busy", text: hold ? "Listening…" : "Reading window…" });
  try {
    const [data, command] = await Promise.all([
      desktop.run("capture", request),
      hold ? listen(signal) : null,
    ]);
    signal.throwIfAborted();
    if (command === "cancel") return dismiss();
    if (data.after === hud.getNativeWindowHandle().readUInt32LE())
      throw Error("Lucia took focus");
    const { text, count } = brain.redact(brain.reconstruct(data.ocr.lines));
    if (!text.trim())
      throw Error("No text found. Try a window with visible text.");
    const id = randomUUID();
    const { ocr, ...info } = data;
    source = { ...info, id };
    current = {
      id,
      time: Date.now(),
      text,
      app: data.app,
      count,
      ms: ocr.ms,
      ...brain.route(text, data.app, db.items),
    };
    db.items.unshift(current);
    save();
    showCapture();
    if (command) return runVoice(command).catch(errorView);
  } catch (error) {
    if (signal.aborted) return;
    if (recording) restartVoice();
    signal.throwIfAborted();
    errorView(error);
  }
}
async function runVoice(command) {
  const actions = {
    "translate to telugu": "Telugu",
    "make it shorter": "Shorter",
    summarize: "Summarize",
    "draft a reply": "Draft reply",
    "find the error": "Diagnose",
    "extract tasks": "Extract tasks",
    "explain this": "Explain",
    "copy text": "Copy text",
    "read aloud": "Read aloud",
  };
  if (command === "cancel") return showCapture();
  if (!actions[command]) throw Error("Try “summarize” or “make it shorter”.");
  await act(actions[command]);
}
async function selectRegion() {
  const request = targetData();
  const signal = begin();
  const target = await desktop.run("target", request);
  signal.throwIfAborted();
  const { x, y, width, height } = target;
  const bounds = screen.screenToDipRect(null, { x, y, width, height });
  hud.hide();
  const win = await windowFor("snip", bounds);
  if (signal.aborted) {
    win.close();
    return;
  }
  snip = win;
  win.on("closed", () => {
    if (snip === win) snip = null;
  });
  win.showInactive();
}
async function pin(text) {
  const win = await windowFor("pin", { width: 345, height: 230 });
  pins.add(win);
  win.on("closed", () => pins.delete(win));
  win.webContents.send("view", { mode: "pin", text, glass: db.settings.glass });
  win.showInactive();
  log("Pinned card");
}
function copy(text) {
  const old = clipboard.readText();
  const reversible = clipboard
    .availableFormats()
    .every((f) => f === "text/plain");
  clipboard.writeText(text);
  const entry = log("Copied text");
  if (reversible) {
    clipUndo.clear();
    clipUndo.set(entry.id, { old, text });
  }
}
function output(text, action) {
  log(action);
  open({ mode: "result", text, action });
  speak(
    action === "Read aloud"
      ? text
      : action.startsWith("Copy")
        ? "Copied."
        : text.split("\n")[0],
  );
}
function review(plan, text) {
  preview = { plan, token: randomUUID() };
  open({ mode: "review", token: preview.token, text });
}
function history(query = "") {
  open({ mode: "history", items: brain.search(db.items, query), query }, true);
}
async function act(action, options = {}) {
  if (writing || recording) return;
  const signal = begin();
  if (action === "Back") return showCapture();
  if (action === "History") return history();
  if (action === "Settings")
    return open({ mode: "settings", settings: settings() }, true);
  if (action === "Graph")
    return open({
      mode: "graph",
      ...brain.graph(db.items.filter((i) => i.time >= session)),
    });
  if (action === "Activity")
    return open({
      mode: "activity",
      entries: db.audit.map(({ action, id, time, undo }) => ({
        action,
        id,
        time,
        undo: undo?.kind || (clipUndo.has(id) ? "restore" : ""),
      })),
    });
  if (action === "Open") {
    current = db.items.find((p) => p.id === options.id);
    return showCapture();
  }
  if (action === "Undo") {
    const entry = db.audit.find((e) => e.id === options.id);
    if (!entry) return;
    const clip = clipUndo.get(entry.id);
    if (clip) {
      if (
        clipboard.availableFormats().some((f) => f !== "text/plain") ||
        clipboard.readText() !== clip.text
      )
        throw Error("Clipboard changed. Restore skipped.");
      clipboard.writeText(clip.old);
      clipUndo.clear();
      return output("Previous clipboard text restored.", "Restored clipboard");
    }
    if (entry.undo)
      return review(
        { ...entry.undo, entryId: entry.id },
        entry.undo.kind === "close"
          ? "Close issue #" +
              entry.undo.number +
              " in Sanjyit-S/jason-and-lucia?"
          : "Cancel the meeting and notify attendees?\n" + entry.action,
      );
    return;
  }
  if (action === "Save") {
    const { profile, glass, user, key, block, speak } = options;
    db.settings = {
      profile,
      glass,
      user,
      key: key || db.settings.key,
      block,
      speak,
    };
    save();
    return showCapture();
  }
  if (action === "Clear")
    return review(
      { kind: "clear" },
      "Erase all saved captures and concept links on this device?",
    );
  if (action === "Pin") return pin(options.text);
  if (action === "Copy") {
    copy(options.text);
    return;
  }
  if (action === "Test speech")
    return speak("Hi, I'm Lucia. I'm ready when you are.");
  if (!current) throw Error("Tap Ctrl + Shift in a source window first.");
  const { text } = current;
  if (action === "Inspect") return open({ mode: "inspect", item: current });
  if (action === "Snip") return selectRegion();
  if (action === "Pin text") return pin(text);
  if (action === "Copy text") {
    copy(text);
    return output(text, "Copy text");
  }
  if (action === "Read aloud") return output(text, "Read aloud");
  if (action === "Voice") {
    open({ mode: "busy", text: "Listening…" });
    return runVoice(await listen(signal));
  }
  if (action === "Find docs")
    return open({ mode: "docs", term: text.split("\n")[0].slice(0, 75) }, true);
  if (["Check calendar", "Book meeting"].includes(action))
    return open(
      {
        mode: "meeting",
        book: action === "Book meeting",
        start: brain.meeting(text),
      },
      true,
    );
  if (action === "Append Sheets") return open({ mode: "sheets" }, true);
  open({
    mode: "busy",
    text: action === "Lookup" ? "Fetching reference…" : "Working…",
  });
  if (action === "Fill profile") {
    const target = targetData();
    const profile = db.settings.profile;
    const { fields } = await desktop.run("inspect", { ...target, profile });
    signal.throwIfAborted();
    if (!fields.length)
      throw Error(
        "No empty matching fields. Add a profile in Settings or enable browser accessibility.",
      );
    const values = Object.fromEntries(fields.map((f) => [f, profile[f]]));
    return review(
      { kind: "fill", target, profile: values },
      "Fill these fields in " +
        current.app +
        "?\n" +
        fields.map((f) => f + " → " + profile[f]).join("\n"),
    );
  }
  if (action === "Lookup") {
    const result = await tools.docs(options.provider, options.term, signal);
    signal.throwIfAborted();
    return output(result, "Reference");
  }
  if (action === "Availability") {
    const free = await tools.available(db.settings, options, signal);
    signal.throwIfAborted();
    log("Calendar checked");
    if (!free)
      return open({
        mode: "conflict",
        text: "This time overlaps a calendar event.",
      });
    if (!options.book)
      return output(
        "Available · " + options.start.replace("T", " ") + " for 30 minutes.",
        "Available",
      );
    return review(
      {
        kind: "event",
        title: options.title,
        start: options.start,
        email: options.email,
      },
      "Book on Google Calendar\n" +
        options.title +
        "\n" +
        options.start.replace("T", " ") +
        " · 30 min · " +
        Intl.DateTimeFormat().resolvedOptions().timeZone +
        "\n" +
        (options.email ? "Invite " + options.email : "Personal event"),
    );
  }
  if (["Copy CSV", "Copy JSON", "Sheets"].includes(action)) {
    const rows = await tools.rowsFor(text, signal);
    signal.throwIfAborted();
    if (action === "Sheets")
      return review(
        { kind: "sheet", sheet: options.sheet, range: options.range, rows },
        "Append to " +
          options.sheet +
          " · " +
          options.range +
          "\n" +
          brain.csv(rows),
      );
    const value =
      action === "Copy CSV" ? brain.csv(rows) : JSON.stringify(rows, null, 2);
    copy(value);
    return output(value, action);
  }
  const linked = db.items.find((p) => p.id === current.link);
  const stitch = action.startsWith("Share ") && linked;
  const result = await tools.think(
    stitch ? "Share fix" : action,
    stitch
      ? "Earlier trace:\n" + linked.text.slice(-4500) + "\nThread:\n" + text
      : text,
    signal,
  );
  signal.throwIfAborted();
  if (action === "GitHub issue") {
    const title =
      text.match(/.*(?:Error|Exception).*/i)?.[0].slice(0, 100) ||
      "Crash report";
    return review(
      { kind: "issue", title, body: result },
      "Create public issue · Sanjyit-S/jason-and-lucia\n" +
        title +
        "\n\n" +
        result,
    );
  }
  output(result, action);
}
async function confirm(token) {
  if (!preview || token !== preview.token || writing) return;
  const { plan } = preview;
  preview = null;
  writing = true;
  send({ mode: "busy", text: "Applying…" });
  const signal = controller.signal;
  try {
    if (plan.kind === "clear") {
      db.items = [];
      current = source = null;
      log("Cleared capture history");
      return showCapture();
    }
    if (plan.kind === "fill") {
      const result = await desktop.run("fill", {
        ...plan.target,
        profile: plan.profile,
      });
      return output(
        "Filled " +
          result.fields.length +
          " fields. Check the form before submitting.",
        "Filled profile",
      );
    }
    const result = await tools.publish(
      db.settings,
      plan,
      AbortSignal.timeout(30000),
    );
    if (plan.entryId) delete db.audit.find((e) => e.id === plan.entryId).undo;
    log(result.text, result.undo);
    if (!signal.aborted)
      open({ mode: "result", text: result.text, action: "Completed" });
  } catch (error) {
    log("Unconfirmed · " + plan.kind);
    throw error;
  } finally {
    writing = false;
  }
}
async function handle(event, action, data = {}) {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (pins.has(win)) {
    if (action === "Close") win.close();
    return;
  }
  if (win === snip && snip) {
    if (action === "Close") return dismiss();
    if (action !== "Crop") return;
    const { width, height } = snip.getContentBounds();
    const crop = {
      x: Math.floor((data.x * source.width) / width),
      y: Math.floor((data.y * source.height) / height),
      width: Math.floor((data.width * source.width) / width),
      height: Math.floor((data.height * source.height) / height),
    };
    snip.close();
    snip = null;
    return capture(false, crop);
  }
  if (win !== hud) return;
  if (action === "Size") return position(data.height);
  if (action === "Close") return dismiss();
  if (action === "Search") return brain.search(db.items, data.query);
  if (action === "Confirm") return confirm(data.token);
  return act(action, data);
}
async function start() {
  storage = path.join(app.getPath("userData"), "memory.bin");
  if (fs.existsSync(storage))
    db = JSON.parse(safeStorage.decryptString(fs.readFileSync(storage)));
  hud = await windowFor("hud", { width: 490, height: 150 });
  ipcMain.handle("lucia", async (...args) => {
    try {
      return await handle(...args);
    } catch (e) {
      if (e.name !== "AbortError") errorView(e);
    }
  });
  const icon = await hud.webContents.executeJavaScript("window.trayIcon()");
  tray = new Tray(nativeImage.createFromDataURL(icon));
  tray.setToolTip("Lucia · Ctrl + Shift");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Show Lucia", click: showCapture },
      { label: "Search captures", click: () => act("History") },
      { label: "Settings", click: () => act("Settings") },
      { label: "Quit Lucia", click: () => app.quit() },
    ]),
  );
  tray.on("click", showCapture);
  globalShortcut.register("Control+Shift+Space", () => {
    if (!writing) act("History");
  });
  restartVoice();
  loadNarrator();
  desktop = bridge(false, (event, handle) => {
    if (event === "exit" && !quitting)
      return errorView(Error("Windows capture unavailable. Restart Lucia."));
    if (event === "ready") return showCapture();
    if (event === "tap" || event === "listen")
      capture(event === "listen", null, handle);
  });
  app.on("second-instance", showCapture);
}
app.on("before-quit", () => {
  quitting = true;
  narrator?.kill();
  globalShortcut.unregisterAll();
  desktop?.stop();
  voice?.stop();
});

module.exports = { capture };
