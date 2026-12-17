const rules = [
  /\b(?:bearer|basic)\s+[\w+/=._-]+/gi,
  /(?:["']?[\w.-]*(?:secret|token|pass(?:word|wd)?|api[ _-]?key|authorization|private[ _-]?key|connection_string)[\w.-]*["']?\s*[:=]\s*)[^\n]+/gim,
  /^[A-Z][A-Z0-9_]{2,}\s*=\s*[^\n]+/gm,
  /-----BEGIN [\w ]*PRIVATE KEY-----[\s\S]*?(?:-----END [\w ]*PRIVATE KEY-----|$)/g,
  /\b(?:sk[-_]|gh[pousr]_|github_pat_|xox[baprs]-|AIza|AKIA)[\w-]{8,}/g,
  /[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi,
  /(?<!\w)\+?\d(?:[ ()-]*\d){8,18}(?!\w)/g,
];
function redact(text) {
  let count = 0;
  for (const rule of rules)
    text = text.replace(rule, () => {
      count++;
      return "[hidden]";
    });
  return { text, count };
}

function reconstruct(lines) {
  const rows = [];
  for (const item of [...lines].sort((a, b) => a.y - b.y || a.x - b.x)) {
    let row = rows.at(-1);
    if (!row || Math.abs(row.y - item.y) > Math.max(4, item.height * 0.6)) {
      row = { y: item.y, cells: [] };
      rows.push(row);
    }
    row.cells.push(item);
  }
  return rows
    .map((r) =>
      r.cells
        .sort((a, b) => a.x - b.x)
        .map((c) => c.text)
        .join("\t"),
    )
    .join("\n");
}
const chips = {
  STACK_TRACE: ["Diagnose", "Suggest patch", "GitHub issue"],
  MEETING: ["Check calendar", "Book meeting", "Reschedule"],
  FORM: ["Fill profile", "Extract fields", "Pin text"],
  MESSAGE: ["Draft reply", "Short reply", "Extract tasks"],
  TABLE: ["Copy CSV", "Copy JSON", "Append Sheets"],
  STUDY: ["Explain", "Find docs", "Study notes"],
  ARTICLE: ["Summarize", "Extract tasks", "Find docs"],
  TEXT: ["Copy text", "Summarize", "Pin text"],
};
function route(text, app = "", previous = []) {
  let type = "TEXT";
  if (
    /stack trace|traceback|exception\b|\b\w*error\s*:|panic:|failed to compile|at .+\.\w+:\d+:\d+/i.test(
      text,
    )
  )
    type = "STACK_TRACE";
  else if (
    /\b(meet(?:ing)?|schedule|sync up|catch up|appointment|call)\b/i.test(
      text,
    ) &&
    /\b(?:mon|tue|wed|thu|fri|sat|sun|today|tomorrow)|\d\s*(?:am|pm)|\d+:\d\d/i.test(
      text,
    )
  )
    type = "MEETING";
  else if (
    (
      text.match(
        /\b(?:first name|last name|full name|company|email address|phone|city|postal code|your name)\b/gi,
      ) || []
    ).length >= 2
  )
    type = "FORM";
  else if (
    /slack|whatsapp|teams|outlook|gmail|reply|inbox|send a message|compose|subject:|dear |hi there/i.test(
      app + " " + text,
    )
  )
    type = "MESSAGE";
  else if (
    /invoice|subtotal|quantity|unit price|chart|revenue|spreadsheet/i.test(
      text,
    ) ||
    text.split("\n").filter((l) => /\t|[,|;].*\d/.test(l)).length >= 3
  )
    type = "TABLE";
  else if (
    /equation|theorem|lecture|chapter|integral|formula|[∫∑√]|--\w+|import \w+/i.test(
      text,
    )
  )
    type = "STUDY";
  else if (text.length > 160) type = "ARTICLE";
  const actions = [...chips[type]];
  const linked =
    type === "MESSAGE" &&
    previous
      .slice(0, 5)
      .find((p) => p.type === "STACK_TRACE" && Date.now() - p.time < 300000);
  if (linked)
    actions.splice(
      1,
      1,
      "Share " + (linked.text.match(/\b\w+Error\b/i)?.[0] || "fix"),
    );
  return { type, actions, link: linked?.id };
}
function table(text) {
  const lines = text.trim().split(/\n/).filter(Boolean);
  const split = (line) => {
    if (line.includes("\t")) return line.split("\t");
    if (line.includes("|")) return line.replace(/^\||\|$/g, "").split("|");
    if (line.includes(","))
      return line
        .split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)
        .map((v) => v.trim().replace(/^"|"$/g, "").replaceAll('""', '"'));
    return line.split(/\s{2,}|\s+(?=[$€₹+-]?\d[\d.%]*\b)/);
  };
  const rows = lines.map((line) => split(line).map((s) => s.trim()));
  if (!rows.some((r) => r.length > 1))
    throw Error(
      "No columns detected. Snip the table or chart labels more tightly.",
    );
  return rows;
}
function csv(rows) {
  return rows
    .map((row) =>
      row
        .map(
          (v) =>
            '"' +
            (/^[=+@-]/.test(v) && !/^-\d+(\.\d+)?$/.test(v) ? "'" : "") +
            v.replaceAll('"', '""') +
            '"',
        )
        .join(","),
    )
    .join("\r\n");
}
function meeting(text, now = new Date()) {
  const found = text.match(
    /\b(today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b[^\d\n]{0,20}(\d{1,2})(?::(\d\d))?\s*(am|pm)?\b/i,
  );
  if (!found) return "";
  const [, day, h, m = "00", period] = found.map((x) => x?.toLowerCase());
  const week = [
    "sunday",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
  ];
  const delta =
    day === "today"
      ? 0
      : day === "tomorrow"
        ? 1
        : (week.indexOf(day) - now.getDay() + 7) % 7;
  const date = new Date(now);
  let hour = Number(h);
  if (hour > 23 || Number(m) > 59 || (period && hour > 12)) return "";
  if (period) hour = (hour % 12) + (period === "pm" ? 12 : 0);
  else if (hour >= 1 && hour <= 7) hour += 12;
  date.setDate(date.getDate() + delta);
  date.setHours(hour, +m, 0, 0);
  if (date < now && week.includes(day)) date.setDate(date.getDate() + 7);
  return new Date(date - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
function concepts(text) {
  const stop = new Set(
    "that this with from will then into your about have where what when were there would minutes minute just before ago table time after while seen show find please these click here more file home search view edit help lucia window settings copy text chrome".split(
      " ",
    ),
  );
  return [
    ...new Set(
      (text.toLowerCase().match(/[\p{L}][\p{L}\d_+-]{2,}/gu) || []).filter(
        (w) => !stop.has(w),
      ),
    ),
  ].slice(0, 300);
}
function search(items, query, now = Date.now()) {
  const time = query.match(/(\d+)\s*(min\w*|hour\w*)\s*ago/i);
  const age = time ? +time[1] * (/^hour/i.test(time[2]) ? 60 : 1) : 0;
  const terms = concepts(query.replace(time?.[0] || "", ""));
  return items
    .map((p) => {
      const haystack = (p.app + " " + p.type + " " + p.text).toLowerCase();
      const hits = terms.filter((t) => haystack.includes(t));
      const distance = time ? Math.abs((now - p.time) / 60000 - age) : 0;
      const offset = Math.max(0, p.text.toLowerCase().indexOf(hits[0]) - 45);
      return {
        id: p.id,
        app: p.app,
        time: p.time,
        snippet: p.text.slice(offset, offset + 180),
        score: (terms.length ? hits.length : 1) / (1 + distance / 10),
      };
    })
    .filter((p) => p.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 40);
}
function graph(items) {
  const nodes = items
    .slice(0, 12)
    .map((p) => ({
      id: p.id,
      title: p.app + " · " + p.type,
      terms: concepts(p.text),
    }));
  const edges = [];
  for (const [i, node] of nodes.entries()) {
    for (const other of nodes.slice(i + 1)) {
      const shared = node.terms
        .filter((t) => other.terms.includes(t))
        .sort((a, b) => b.length - a.length);
      if (shared.length >= 2 || shared[0]?.length >= 7)
        edges.push({ a: node.id, b: other.id, label: shared[0] });
    }
  }
  return { nodes, edges };
}
module.exports = {
  redact,
  reconstruct,
  route,
  table,
  csv,
  meeting,
  search,
  graph,
};
