import { handle } from "./handler.ts";
import assert from "node:assert/strict";
const id = "b64b949d-368e-4671-905a-6d46749337b7";
const request = (body: unknown, key = "fake", extra = {}) =>
  new Request("https://example.invalid/mcp", {
    method: "POST",
    headers: {
      authorization: "Bearer " + key,
      accept: "application/json, text/event-stream",
      "content-type": "application/json",
      ...extra,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, ...body as object }),
  });
const tool = (name: string, args: unknown) => ({
  method: "tools/call",
  params: { name, arguments: args },
});
const init = {
  method: "initialize",
  params: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "test", version: "1" },
  },
};
const base = "https://example.invalid";
Deno.test("handshake, list, scoped search, create and update", async () => {
  const calls: unknown[] = [];
  const mock: typeof fetch = (url, options) => {
    const args = JSON.parse(String(options?.body));
    calls.push([
      url,
      new Headers(options?.headers).get("x-integration-id"),
      args,
    ]);
    const task = { id, title: "task", user_id: "not-for-client" };
    return Promise.resolve(Response.json(
      args.p_action === "authorize"
        ? { authorized: true }
        : args.p_action === "search_tasks_per_day"
        ? { tasks: [task] }
        : { task },
    ));
  };
  const call = async (msg: unknown, key = "fake") => {
    const r = await handle(request(msg, key), base, "service", mock);
    assert.equal(r.status, 200);
    return await r.json();
  };
  assert.equal((await call(init)).result.serverInfo.name, "tryjunie");
  const tools = (await call({ method: "tools/list" })).result.tools;
  assert.deepEqual(tools.map((t: { name: string }) => t.name).sort(), [
    "create_task",
    "finish_task",
    "pause_task",
    "reorder_tasks",
    "resume_task",
    "search_tasks_per_day",
    "start_task",
    "update_task",
  ]);
  const date = "2027-01-01";
  const out = await call(tool("search_tasks_per_day", { date }));
  assert.deepEqual(JSON.parse(out.result.content[0].text), {
    tasks: [{ id, title: "task" }],
  });
  const create = { title: "task", task_date: date, estimated_minute: 15 };
  const update = { id, start_time: "2027-01-01T09:00:00+09:00" };
  for (
    const [name, args] of [["create_task", create], [
      "update_task",
      update,
    ]] as const
  ) {
    const result = await call(tool(name, args), "other");
    assert.equal(JSON.parse(result.result.content[0].text).task.id, id);
  }
  assert.deepEqual(calls.slice(2), [
    [base + "/rest/v1/rpc/mcp_task_action", null, {
      p_key: "fake",
      p_action: "search_tasks_per_day",
      p_args: { date },
    }],
    [base + "/functions/v1/task-management", "other", create],
    [base + "/functions/v1/update-task", "other", update],
  ]);
});
Deno.test("reject missing or revoked key, browser origins and invalid inputs", async () => {
  let calls = 0;
  const deny: typeof fetch = () => {
    calls++;
    return Promise.resolve(new Response("private detail", { status: 403 }));
  };
  assert.equal(
    (await handle(request(init, ""), base, "service", deny)).status,
    401,
  );
  assert.equal(
    (await handle(
      request(init, "fake", { origin: "https://elsewhere.invalid" }),
      base,
      "service",
      deny,
    )).status,
    403,
  );
  assert.equal(
    (await handle(request(init), base, "service", deny)).status,
    401,
  );
  for (
    const msg of [
      tool("create_task", { title: "x", user_id: id }),
      tool("update_task", { id }),
      tool("search_tasks_per_day", { date: "2027-02-30" }),
      tool("update_task", {
        id,
        start_time: "2027-01-01T11:00:00Z",
        end_time: "2027-01-01T10:00:00Z",
      }),
    ]
  ) {
    const reply = await (await handle(request(msg), base, "service", deny))
      .json();
    assert.ok(reply.error || reply.result?.isError);
  }
  assert.equal(calls, 1);
  const error = await (await handle(
    request(tool("create_task", { title: "x" })),
    base,
    "service",
    deny,
  )).json();
  assert.ok(error.result.isError);
  assert.ok(!JSON.stringify(error).includes("private detail"));
});
Deno.test("dispatch scoped timer and ordering tools; never return private upstream fields", async () => {
  const rpc: typeof fetch = (url, opts) => {
    assert.equal(url, base + "/rest/v1/rpc/mcp_task_action");
    assert.equal(
      new Headers(opts?.headers).get("authorization"),
      "Bearer service",
    );
    const { p_key, p_action, p_args } = JSON.parse(String(opts?.body));
    assert.equal(p_key, "fake");
    const task = {
      id,
      title: "sample",
      status: "paused",
      active_seconds: 420,
      user_id: "private",
    };
    if (p_action === "reorder_tasks") {
      assert.deepEqual(p_args.ids, [id]);
      return Promise.resolve(Response.json({ tasks: [task] }));
    }
    assert.deepEqual(p_args, { id });
    return Promise.resolve(Response.json({ task }));
  };
  for (
    const name of [
      "start_task",
      "pause_task",
      "resume_task",
      "finish_task",
      "reorder_tasks",
    ]
  ) {
    const msg = tool(
      name,
      name === "reorder_tasks" ? { date: "2027-01-01", ids: [id] } : { id },
    );
    const reply = await (await handle(request(msg), base, "service", rpc))
      .json();
    assert.match(reply.result.content[0].text, /active_seconds":420/);
    assert.doesNotMatch(JSON.stringify(reply), /private|service/);
  }
  const denied = await (await handle(
    request(tool("resume_task", { id })),
    base,
    "service",
    () => Promise.resolve(Response.json({ error: "invalid_transition" })),
  )).json();
  assert.equal(denied.result.isError, true);
  assert.equal(denied.result.content[0].text, "invalid_transition");
});
