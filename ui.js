const $ = (selector) => document.querySelector(selector);
const main = $("main"),
  section = $("section"),
  nav = $("nav");
const kind = new URLSearchParams(location.search).get("kind");
const perform = window.lucia.perform;
const icons = {
  Voice:
    "M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0z M5 11v1a7 7 0 0 0 14 0v-1 M12 19v3",
  Snip: "M8 3H4v4 M16 3h4v4 M4 17v4h4 M16 21h4v-4 M8 8h8v8H8z",
  History: "M10 3a7 7 0 1 0 .01 0 M15 15l6 6",
  Graph:
    "M5 9a3 3 0 1 0 .01 0 M18 2a3 3 0 1 0 .01 0 M18 16a3 3 0 1 0 .01 0 M8 10l7-4 M8 14l7 4",
  Activity: "M3 10a9 9 0 1 1 1 7 M3 4v6h6 M12 7v5l4 2",
  Settings:
    "M3 7h4m4 0h10M3 17h10m4 0h4 M9 5a2 2 0 1 0 .01 0 M15 15a2 2 0 1 0 .01 0",
  Close: "M6 6l12 12M6 18L18 6",
  Back: "M20 12H4m7-7-7 7 7 7",
};
window.trayIcon = async () => {
  const image = $("img");
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#9557dc";
  ctx.beginPath();
  ctx.roundRect(0, 0, 64, 64, 16);
  ctx.fill();
  ctx.drawImage(image, 0, 0, 64, 64);
  return canvas.toDataURL();
};
function el(parent, tag, text, cls) {
  const item = document.createElement(tag);
  if (text) item.textContent = text;
  if (cls) item.className = cls;
  parent.append(item);
  return item;
}
function button(parent, label, click, cls) {
  const b = el(parent, "button", label, cls);
  b.type = "button";
  b.onclick = click || (() => perform(label));
  return b;
}
function icon(name) {
  const b = button(nav, name);
  b.title = name === "History" ? "Search · Ctrl + Shift + Space" : name;
  b.setAttribute("aria-label", name);
  b.innerHTML =
    '<svg viewBox="0 0 24 24"><path d="' + icons[name] + '"/></svg>';
}
function toolbar(parent = section) {
  return el(parent, "div", "", "toolbar");
}
function input(form, title, name, value = "", type = "text", wide = false) {
  const label = el(form, "label", title, wide ? "wide" : "");
  const node = el(label, "input");
  node.name = name;
  node.type = type;
  node.autocomplete = "off";
  node.value = value;
  node.maxLength = 300;
  return node;
}
function select(form, title, choices, value) {
  const label = el(form, "label", title);
  const node = el(label, "select");
  for (const choice of choices) el(node, "option", choice).value = choice;
  node.value = value;
  return node;
}
function submit(form, label, action) {
  const row = toolbar(form);
  button(row, "Cancel", () => perform("Back"));
  const b = el(row, "button", label, "primary");
  b.type = "submit";
  form.onsubmit = (e) => {
    e.preventDefault();
    action(Object.fromEntries(new FormData(form)));
  };
}
function drawForm(view) {
  const form = el(section, "form");
  if (view.mode === "settings") {
    const s = view.settings;
    const glass = select(form, "Glass", ["frosted", "clear", "blur"], s.glass);
    glass.onchange = () =>
      (document.documentElement.dataset.glass = glass.value);
    const speech = input(form, "Spoken responses", "speak", "", "checkbox");
    speech.checked = s.speak;
    const labels = {
      name: "Full name",
      first: "First name",
      last: "Last name",
      email: "Email",
      phone: "Phone",
      team: "Company or team",
      city: "City",
    };
    for (const key in labels) input(form, labels[key], key, s.profile[key]);
    input(
      form,
      "Block apps or sites · comma separated",
      "block",
      s.block.join(", "),
      "text",
      true,
    );
    input(form, "Composio user ID", "user", s.user);
    input(form, "Project API key", "key", "", "password").placeholder =
      s.configured ? "Saved" : "Optional";
    button(form, "Test voice", () => perform("Test speech"));
    button(form, "Clear capture history", () => perform("Clear"), "wide");
    submit(form, "Save", (data) =>
      perform("Save", {
        glass: glass.value,
        speak: speech.checked,
        block: data.block
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean),
        user: data.user,
        key: data.key,
        profile: Object.fromEntries(
          Object.keys(labels).map((key) => [key, data[key].trim()]),
        ),
      }),
    );
  } else if (view.mode === "docs") {
    const provider = select(
      form,
      "Reference",
      ["Wikipedia", "PyPI", "npm", "CLI"],
      "Wikipedia",
    );
    input(form, "Public lookup term", "term", view.term).required = true;
    el(
      form,
      "div",
      "Only the lookup term is sent to the selected reference.",
      "wide note",
    );
    submit(form, "Look up", (data) =>
      perform("Lookup", { ...data, provider: provider.value }),
    );
  } else if (view.mode === "meeting") {
    input(
      form,
      "Local time · 30 minutes",
      "start",
      view.start,
      "datetime-local",
      true,
    ).required = true;
    if (view.book) {
      input(form, "Title", "title", "Meeting").required = true;
      input(form, "Guest · optional", "email", "", "email");
    }
    el(
      form,
      "div",
      "Google Calendar · primary · " +
        Intl.DateTimeFormat().resolvedOptions().timeZone,
      "wide note",
    );
    submit(form, view.book ? "Check & review" : "Check availability", (data) =>
      perform("Availability", { ...data, book: view.book }),
    );
  } else {
    input(form, "Google spreadsheet ID", "sheet", "", "text", true).required =
      true;
    input(form, "Range", "range", "Sheet1!A1", "text", true).required = true;
    submit(form, "Preview rows", (data) => perform("Sheets", data));
  }
  form.querySelector("input,select")?.focus();
}
const date = (time) =>
  new Date(time).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
function drawHistory(view) {
  const search = el(section, "input");
  search.placeholder = "Search captures · API limit 20 minutes ago";
  search.value = view.query;
  const list = el(section, "div", "", "list");
  function render(items) {
    list.replaceChildren();
    if (!items.length) el(list, "div", "No captures found.", "note");
    for (const item of items) {
      const row = button(list, "", () => perform("Open", { id: item.id }));
      el(row, "small", item.app + " · " + date(item.time));
      el(row, "div", item.snippet);
    }
    resize();
  }
  search.oninput = async () => {
    const query = search.value;
    const items = await perform("Search", { query });
    if (query === search.value) render(items);
  };
  render(view.items);
  search.focus();
}
function drawGraph({ nodes, edges }) {
  if (!nodes.length)
    return el(
      section,
      "div",
      "Capture a window to start a session graph.",
      "note",
    );
  const canvas = el(section, "canvas");
  canvas.width = 860;
  canvas.height = 470;
  const ctx = canvas.getContext("2d");
  const points = nodes.map((n, i) => ({
    x: 430 + 344 * Math.sin((i * 2 * Math.PI) / nodes.length),
    y: 235 - 195 * Math.cos((i * 2 * Math.PI) / nodes.length),
    ...n,
  }));
  ctx.strokeStyle = "#cbbcff88";
  ctx.lineWidth = 2;
  for (const edge of edges) {
    const a = points.find((p) => p.id === edge.a),
      b = points.find((p) => p.id === edge.b);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  for (const [i, p] of points.entries()) {
    ctx.fillStyle = "#ecdafa";
    ctx.beginPath();
    ctx.arc(p.x, p.y, 25, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#251f33";
    ctx.textAlign = "center";
    ctx.font = "bold 22px Segoe UI";
    ctx.fillText(i + 1, p.x, p.y + 7);
  }
  const list = el(section, "div", "", "list");
  for (const [i, n] of nodes.entries()) {
    const row = button(list, i + 1 + " · " + n.title, () =>
      perform("Open", { id: n.id }),
    );
    const links = edges
      .filter((e) => e.a === n.id || e.b === n.id)
      .map(
        (e) =>
          e.label +
          " → " +
          (nodes.findIndex((t) => t.id === (e.a === n.id ? e.b : e.a)) + 1),
      );
    el(row, "small", links.join("  ·  ") || n.terms.slice(0, 4).join(" · "));
  }
}
function resize() {
  if (kind === "hud" && !main.hidden)
    perform("Size", {
      height: Math.ceil(
        90 + section.offsetHeight + (section.childElementCount ? 10 : 0),
      ),
    });
}
new ResizeObserver(resize).observe(section);
window.lucia.onView((view) => {
  const { mode, item, text } = view;
  document.documentElement.dataset.glass = view.glass;
  main.hidden = false;
  main.className = mode;
  section.replaceChildren();
  nav.replaceChildren();
  const titles = {
    inspect: "Captured text",
    welcome: "Lucia",
    busy: text,
    capture: "Lucia",
    graph: "Session graph",
    history: "Search captures",
    settings: "Settings",
    activity: "Activity",
    result: view.action,
    review: "Review action",
    error: "Lucia",
    pin: "Pinned",
    meeting: "Meeting",
    conflict: "Calendar conflict",
    sheets: "Append rows",
    docs: "Find documentation",
  };
  $("strong").textContent = titles[mode];
  $("#heading").onclick = item ? () => perform("Inspect") : null;
  $("#heading").title = item
    ? "View capture and more actions · " + item.app
    : "";
  $("small").textContent =
    mode === "welcome"
      ? "Tap Ctrl + Shift · Hold to speak"
      : item
        ? "Local OCR " +
          item.ms +
          " ms · " +
          item.type.replace("_", " ").toLowerCase()
        : "";
  if (["welcome", "capture"].includes(mode)) {
    if (item) {
      icon("Voice");
      icon("Snip");
    }
    for (const name of ["History", "Graph", "Activity", "Settings"]) icon(name);
  } else if (mode !== "busy" && mode !== "pin") icon("Back");
  icon("Close");
  if (mode === "inspect") {
    el(section, "pre", item.text);
    const bar = el(section, "div", "", "options");
    for (const action of [
      "Copy text",
      "Pin text",
      "Read aloud",
      "Summarize",
      "Explain",
      "Find docs",
      "Draft reply",
      "Extract tasks",
      "Diagnose",
      "Suggest patch",
      "GitHub issue",
      "Check calendar",
      "Book meeting",
      "Fill profile",
      "Copy CSV",
      "Copy JSON",
      "Append Sheets",
    ])
      button(bar, action);
  } else if (mode === "capture") {
    const row = el(section, "div", "", "actions");
    for (const label of item.actions) button(row, label);
    if (item.count)
      el(
        section,
        "div",
        item.count +
          " sensitive match" +
          (item.count === 1 ? "" : "es") +
          " redacted",
        "badge",
      );
  } else if (mode === "history") drawHistory(view);
  else if (mode === "graph") drawGraph(view);
  else if (mode === "activity") {
    if (!view.entries.length) el(section, "div", "No actions yet.", "note");
    for (const entry of view.entries) {
      const row = el(section, "div", "", "log");
      const label = el(row, "div", entry.action);
      el(label, "small", date(entry.time));
      if (entry.undo)
        button(
          row,
          { cancel: "Cancel event", close: "Close issue", restore: "Undo" }[
            entry.undo
          ],
          () => perform("Undo", { id: entry.id }),
        );
    }
  } else if (["settings", "meeting", "sheets", "docs"].includes(mode))
    drawForm(view);
  else if (mode === "review") {
    el(section, "pre", text);
    const row = toolbar();
    button(row, "Cancel", () => perform("Back"));
    button(
      row,
      "Confirm",
      () => perform("Confirm", { token: view.token }),
      "primary",
    );
  } else if (mode === "conflict") {
    el(section, "pre", text);
    const row = toolbar();
    button(row, "Book meeting");
    button(row, "Reschedule");
  } else if (mode === "result" || mode === "pin" || mode === "error") {
    el(section, "pre", text);
    if (mode === "result") {
      const row = toolbar();
      button(row, "Pin", () => perform("Pin", { text }));
      const copy = button(
        row,
        view.action === "Suggest patch" ? "Copy patch" : "Copy",
        async () => {
          await perform("Copy", { text });
          copy.textContent = "Copied";
        },
        "primary",
      );
    }
    if (mode === "error") button(toolbar(), "Settings");
  }
  resize();
});
if (kind === "snip") {
  document.body.className = "snip";
  const box = $("#selection");
  let start;
  function area(e) {
    return {
      x: Math.min(start.x, e.clientX),
      y: Math.min(start.y, e.clientY),
      width: Math.abs(start.x - e.clientX),
      height: Math.abs(start.y - e.clientY),
    };
  }
  document.onpointerdown = (e) => {
    if (e.button !== 0) return perform("Close");
    start = { x: e.clientX, y: e.clientY };
    document.body.setPointerCapture(e.pointerId);
  };
  document.onpointermove = (e) => {
    if (!start) return;
    const rect = area(e);
    box.hidden = false;
    Object.assign(box.style, {
      left: rect.x + "px",
      top: rect.y + "px",
      width: rect.width + "px",
      height: rect.height + "px",
    });
  };
  document.onpointerup = (e) => {
    if (!start) return;
    const rect = area(e);
    start = null;
    if (rect.width > 8 && rect.height > 8) perform("Crop", rect);
    else box.hidden = true;
  };
}
