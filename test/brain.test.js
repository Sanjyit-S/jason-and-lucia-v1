const test = require("node:test");
const assert = require("node:assert/strict");
const {
  redact,
  route,
  table,
  csv,
  meeting,
  graph,
  search,
  reconstruct,
} = require("../brain");
const { publish, available } = require("../tools");
test("sensitive strings never enter the downstream record", () => {
  const source =
    'password: hiddenword\nGH_TOKEN=abcd\n+91 98765 43210\njohn@example.com\nsk-abcdefghi000\nitem = data["key"]';
  const clean = redact(source);
  assert.equal(clean.count, 5);
  assert.doesNotMatch(clean.text, /hiddenword|abcd|98765|john/);
  assert.match(clean.text, /item =/);
});
test("three chips per scenario, recent cross-window link expires", () => {
  for (const [text, type] of [
    ["KeyError: id", "STACK_TRACE"],
    ["meet Friday at 4", "MEETING"],
    ["full name\nphone", "FORM"],
    ["Slack", "MESSAGE"],
    ["invoice", "TABLE"],
    ["theorem", "STUDY"],
    ["essay ".repeat(40), "ARTICLE"],
    ["...", "TEXT"],
  ]) {
    const result = route(text);
    assert.equal(result.type, type);
    assert.equal(result.actions.length, 3);
  }
  const error = {
    id: "a",
    type: "STACK_TRACE",
    text: "KeyError: price",
    time: Date.now(),
  };
  assert.equal(route("reply", "Slack", [error]).link, "a");
  assert.equal(
    route("reply", "Slack", [...Array(5).fill({}), error]).link,
    undefined,
  );
  assert.equal(
    route("reply", "Slack", [{ ...error, time: 1 }]).link,
    undefined,
  );
});
test("rebuilds OCR cells, quotes CSV and prevents formula execution", () => {
  const rows = table(
    reconstruct([
      { x: 90, y: 15, height: 22, text: "Price" },
      { x: 2, y: 14, height: 22, text: "Item" },
      { x: 3, y: 66, height: 22, text: "A" },
      { x: 88, y: 66, height: 22, text: "2" },
    ]),
  );
  assert.deepEqual(rows, [
    ["Item", "Price"],
    ["A", "2"],
  ]);
  assert.equal(csv([["=1", 'a"b', "-2"]]), '"\'=1","a""b","-2"');
});
test("resolves weekday and distinguishes noon/midnight", () => {
  const now = new Date(2026, 11, 17, 12);
  assert.equal(meeting("meet Friday at 4", now), "2026-12-18T16:00");
  assert.equal(meeting("tomorrow at 12 am", now), "2026-12-18T00:00");
  assert.equal(meeting("tomorrow at 12 pm", now), "2026-12-18T12:00");
  assert.equal(meeting("tomorrow at 99:99", now), "");
});
test("ranks by time and links common concepts", () => {
  const now = Date.now();
  const items = [
    { id: "a", time: now, text: "API limit throttling" },
    { id: "b", time: now - 1200000, text: "API limit table throttling" },
  ];
  assert.equal(
    search(
      items,
      "Where was that API limit table I saw 20 minutes ago?",
      now,
    )[0].id,
    "b",
  );
  assert.equal(graph(items).edges[0].label, "throttling");
});
test("rechecks availability and prevents conflicted or unverified writes", async (t) => {
  const calls = [];
  const settings = { key: "fake", user: "synthetic" };
  const event = { kind: "event", start: "2099-01-01T11:00", title: "Example" };
  let data = { items: [{ status: "confirmed" }] };
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    calls.push(url.split("/").pop());
    return Response.json({ successful: true, data });
  });
  assert.match((await publish(settings, event)).text, /Conflict/);
  assert.deepEqual(calls, ["GOOGLECALENDAR_EVENTS_LIST"]);
  data = {};
  await assert.rejects(available(settings, event), /verify/);
  data = { items: [{ status: "cancelled" }] };
  assert(await available(settings, event));
});
test("ticket and close use the correct repository and returned issue number", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    calls.push(JSON.parse(opts.body).arguments);
    return Response.json({ successful: true, data: { number: 77 } });
  });
  const settings = { user: "synthetic", key: "test" };
  const issue = await publish(settings, {
    kind: "issue",
    title: "Example",
    body: "sample",
  });
  await publish(settings, issue.undo);
  assert.deepEqual(calls[1], {
    owner: "Sanjyit-S",
    repo: "jason-and-lucia",
    issue_number: 77,
  });
});
