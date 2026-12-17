const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
const path = require("node:path");
function bridge(voice, onEvent) {
  let id = 0,
    closed = false;
  const pending = new Map();
  const proc = spawn(
    path.join(
      process.env.SystemRoot,
      "System32/WindowsPowerShell/v1.0/powershell.exe",
    ),
    [
      "-NoProfile",
      "-NonInteractive",
      "-File",
      path.join(__dirname, "worker.ps1"),
      ...(voice ? ["-Voice"] : []),
      ...(path.resolve(process.argv[1] || ".") ===
      path.join(__dirname, "test", "smoke.js")
        ? ["-FixturePid", String(process.pid)]
        : []),
    ],
    {
      windowsHide: true,
      env: {
        SystemRoot: process.env.SystemRoot,
        PATH: process.env.PATH,
        TEMP: process.env.TEMP,
        TMP: process.env.TMP,
        USERPROFILE: process.env.USERPROFILE,
        LOCALAPPDATA: process.env.LOCALAPPDATA,
        APPDATA: process.env.APPDATA,
      },
    },
  );
  proc.stderr.on("data", (b) => console.error(b.toString()));
  createInterface({ input: proc.stdout }).on("line", (line) => {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (message.event) return onEvent(message.event, message.handle);
    const job = pending.get(message.id);
    if (!job) return;
    clearTimeout(job.timer);
    pending.delete(message.id);
    if (message.error) job.reject(Error(message.error));
    else job.resolve(message.data);
  });
  proc.stdin.on("error", () => {});
  proc.once("exit", () => {
    closed = true;
    for (const job of pending.values()) {
      clearTimeout(job.timer);
      job.reject(Error("Windows helper stopped. Restart Lucia."));
    }
    pending.clear();
    onEvent("exit");
  });
  return {
    stop: () => proc.kill(),
    run: (op, data = {}) =>
      new Promise((resolve, reject) => {
        if (closed)
          return reject(Error("Windows helper unavailable. Restart Lucia."));
        const ticket = ++id;
        const timer = setTimeout(() => {
          pending.delete(ticket);
          reject(Error("Windows timed out. Check the source window."));
        }, 15000);
        pending.set(ticket, { resolve, reject, timer });
        proc.stdin.write(JSON.stringify({ ...data, id: ticket, op }) + "\n");
      }),
  };
}
module.exports = bridge;
