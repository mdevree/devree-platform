import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

type Row = { systemid: number; code: string; relationId: string; html: string };
type Message = { type: string; rows?: Row[]; nonce?: string };
const read = (file: string) => readFileSync(new URL("../../browserext/" + file, import.meta.url), "utf8");
const origin = "https://crm.realworks.nl";
const endpoint = "/servlets/objects/rela.agenda/searchAgendaDay";

test("weekagenda haalt de dag binnen dezelfde medewerkersselectie op en levert alleen de gevraagde relatie", async () => {
  const evidence = {
    systemid: 10,
    agrtype: "P",
    agrcode: "42",
    relation_relationid: 55,
    agtype: "Bezichtiging (planner)",
    html_content: "Email: 'a@example.invalid'",
  };
  const response = [
    evidence,
    { ...evidence, systemid: 11, agrcode: "99" },
    { ...evidence, systemid: 12, viewing_block: true },
    { ...evidence, systemid: 13, agrtype: "B" },
  ];
  class FakeXHR {
    status = 200;
    responseText = JSON.stringify([{ ...evidence, html_content: null }]);
    listeners: (() => void)[] = [];
    open(method?: string, url?: string) { void method; void url; }
    getResponseHeader() {
      return "application/json";
    }
    addEventListener(event: string, cb: () => void) {
      if (event === "load") this.listeners.push(cb);
    }
    send(body?: string) {
      void body;
      this.listeners.forEach((cb) => cb());
    }
  }
  const location = { href: origin + "/", origin };
  const pending = [10, 11, 12, 13].map((systemid) => ({
    systemid,
    code: "42",
    relationId: "55",
    at: "2026-11-19T15:00:00Z",
  }));
  let handle: (event: unknown) => Promise<void>;
  let completion: Promise<void> | undefined;
  const rows: Row[] = [];
  let reads = 0;
  const window = {
    location,
    XMLHttpRequest: FakeXHR,
    open() {},
    fetch: async (url: URL, opts: RequestInit) => {
      reads++;
      assert.equal(url.href, origin + endpoint);
      assert.equal(opts.credentials, "same-origin");
      const params = opts.body as URLSearchParams;
      assert.deepEqual(
        [params.get("fromdate"), params.get("todate"), params.get("employees")],
        ["19-11-2026", "19-11-2026", "100003,100000"],
      );
      return Response.json(response);
    },
    addEventListener(type: string, cb: typeof handle) {
      if (type === "message") handle = cb;
    },
    postMessage(message: Message) {
      if (message.type === "DEVREE_VIEWING_PENDING")
        completion = handle({
          source: window,
          origin,
          data: { type: "DEVREE_VIEWING_DATES", nonce: message.nonce, pending },
        });
      if (message.type === "DEVREE_VIEWING_ROWS") rows.push(...message.rows!);
    },
  };
  vm.runInNewContext(read("injected.js"), {
    window,
    location,
    document: { addEventListener() {} },
    HTMLFormElement: class {
      submit() {}
    },
    URL,
    URLSearchParams,
    FormData,
    Request,
    Blob,
    ArrayBuffer,
    AbortController,
    AbortSignal,
    crypto,
    setTimeout: () => 0,
    clearTimeout() {},
  });
  const xhr = new window.XMLHttpRequest();
  xhr.open("POST", endpoint);
  xhr.send("fromdate=01-11-2026&todate=30-11-2026&employees=100003,100000");
  await completion;
  assert.equal(reads, 1);
  assert.deepEqual(
    rows.map((row) => [row.systemid, row.code, row.relationId]),
    [[10, "42", "55"], [13, "42", "55"]],
  );
});

test("de extensie bewaart een onderbroken overdracht en verwijdert hem na bevestiging", async () => {
  const values: Record<string, unknown> = {};
  const storage = {
    getKeys: async () => Object.keys(values),
    get: async (k: string) => ({ [k]: values[k] }),
    set: async (m: typeof values) => Object.assign(values, m),
    remove: async (k: string) => {
      delete values[k];
    },
  };
  type Sender = { id: string; url: string };
  let listener!: (msg: Message, sender: Sender, answer: (a: unknown) => void) => boolean | undefined;
  let attempts = 0;
  vm.runInNewContext(read("viewing-contact-worker.js"), {
    chrome: {
      runtime: {
        id: "ext",
        onMessage: {
          addListener: (cb: typeof listener) => {
            listener = cb;
          },
        },
      },
      storage: { local: storage },
      alarms: { create() {}, onAlarm: { addListener() {} } },
    },
    loadWebhookSecret: async () => "fixture",
    AbortSignal,
    fetch: async () =>
      ++attempts === 1
        ? new Response("", { status: 503 })
        : Response.json({ status: "linked", contactId: 22 }),
  });
  const msg = {
    type: "DEVREE_VIEWING_ROWS",
    rows: [{ systemid: 10, code: "42", relationId: "55", html: "example" }],
  };
  assert.equal(
    listener(msg, { id: "ext", url: "https://example.invalid" }, () => {}),
    undefined,
  );
  const send = (m: Message) =>
    new Promise((resolve) => listener(m, { id: "ext", url: origin + "/" }, resolve));
  await send(msg);
  assert.equal(Object.keys(values).length, 1);
  await send({ type: "DEVREE_VIEWING_ROWS", rows: [] });
  assert.equal(attempts, 2);
  assert.equal(Object.keys(values).length, 0);
});
