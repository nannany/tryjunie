// Run with Node 24 and PGlite in a disposable workspace. No network or real users.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { route, digest } from "../functions/tryjunie-mcp/oauth.ts";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const account = "00000000-0000-4000-8000-000000000001";
const origin = "https://tryjunie.vercel.app";
const resource = origin + "/mcp";
const client_id = "tryjunie-chatgpt";
const redirect_uri = "https://chatgpt.com/connector_platform_oauth_redirect";
const code_verifier = "v".repeat(64);
const params = {
  client_id,
  redirect_uri,
  resource,
  state: "example/+&",
  response_type: "code",
  code_challenge_method: "S256",
  code_challenge: await digest(code_verifier),
  scope: "tasks:manage",
  account,
  decision: "allow",
};
test("OAuth consent to MCP with real PostgreSQL functions", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(
    read("dots.sql")
      .replace(/^.ir (.*)$/gm, (_, p) => read(p))
      .replace(
        "rollback;",
        () => `
 reset role;
 create table auth.users(id uuid primary key);
 insert into auth.users values ('${account}');
 alter table public.tasks alter column id set default gen_random_uuid();
 grant insert on public.tasks to service_role;
 ${read("../migrations/20270101120000_mcp_oauth.sql")}
 do $$ begin
 assert not has_function_privilege('authenticated','public.mcp_oauth(text,jsonb)','execute');
 assert not has_function_privilege('anon','public.mcp_oauth(text,jsonb)','execute');
 end $$;
 set local role service_role;
 `,
      ),
  );
  const send = async (url, opt) => {
    if (url.endsWith("/auth/v1/user"))
      return opt.headers.authorization === "Bearer test"
        ? Response.json({ id: account, role: "authenticated" })
        : new Response(null, { status: 401 });
    assert.equal(url, "https://example.invalid/rest/v1/rpc/mcp_oauth");
    const { p_op, p } = JSON.parse(opt.body);
    const out = await db.query(
      "select public.mcp_oauth($1,$2::jsonb) as result",
      [p_op, JSON.stringify(p)],
    );
    return Response.json(out.rows[0].result);
  };
  const call = (path, options) =>
    route(
      new Request("https://example.invalid/tryjunie-mcp/" + path, options),
      "https://example.invalid",
      "fake",
      send,
    );
  const consent = (args = {}, headers = {}) =>
    call("consent", {
      method: "POST",
      headers: { origin, authorization: "Bearer test", ...headers },
      body: new URLSearchParams({ ...params, ...args }),
    });
  const exchange = (args) =>
    call("token", {
      method: "POST",
      body: new URLSearchParams({ client_id, resource, ...args }),
    });
  const mcp = (token, name, args) =>
    call("mcp", {
      method: "POST",
      headers: {
        authorization: "Bearer " + token,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        ...(name
          ? { method: "tools/call", params: { name, arguments: args } }
          : { method: "tools/list" }),
      }),
    });
  assert.equal((await (await call("resource")).json()).resource, resource);
  assert.equal((await (await call("issuer")).json()).issuer, origin);
  assert.match(
    (await call("mcp")).headers.get("www-authenticate"),
    /oauth-protected-resource/,
  );
  assert.equal((await mcp("sample")).status, 401);
  for (const bad of [
    { client_id: "other" },
    { redirect_uri: redirect_uri + "/" },
    { code_challenge_method: "plain" },
    { scope: "other" },
    { resource: "other" },
    { account: "other" },
  ])
    assert.ok(!(await consent(bad)).ok);
  assert.equal(
    (await consent({}, { origin: "https://example.invalid" })).status,
    403,
  );
  assert.equal(
    (await consent({}, { authorization: "Bearer invalid" })).status,
    401,
  );
  assert.match(
    (await (await consent({ decision: "deny" })).json()).redirect,
    /error=access_denied/,
  );
  const issue = async () => {
    const cb = new URL((await (await consent()).json()).redirect);
    assert.equal(cb.searchParams.get("state"), params.state);
    assert.equal(cb.searchParams.get("iss"), origin);
    const args = {
      grant_type: "authorization_code",
      redirect_uri,
      code_verifier,
      code: cb.searchParams.get("code"),
    };
    assert.equal(
      (await exchange({ ...args, code_verifier: "b".repeat(43) })).status,
      400,
    );
    assert.equal((await exchange({ ...args, resource: "other" })).status, 400);
    const result = await (await exchange(args)).json();
    assert.ok(result.access_token);
    assert.equal((await exchange(args)).status, 400);
    return result;
  };
  const { access_token, refresh_token } = await issue();
  assert.equal((await (await mcp(access_token)).json()).result.tools.length, 8);
  const run = async (name, args) =>
    (await (await mcp(access_token, name, args)).json()).result.content[0].text;
  assert.equal(
    await run("update_task", {
      id: "10000000-0000-4000-8000-000000000002",
      title: "blocked",
    }),
    "task_unavailable",
  );
  const date = "2027-01-01";
  const { task } = JSON.parse(
    await run("create_task", { task_date: date, title: "New" }),
  );
  assert.equal(
    JSON.parse(await run("update_task", { id: task.id, title: "Edited" })).task
      .title,
    "Edited",
  );
  for (const op of ["start_task", "pause_task", "resume_task", "finish_task"])
    assert.equal(JSON.parse(await run(op, { id: task.id })).task.id, task.id);
  const { tasks } = JSON.parse(await run("search_tasks_per_day", { date }));
  assert.equal(tasks.length, 2);
  assert.equal(
    JSON.parse(
      await run("reorder_tasks", {
        date,
        ids: tasks.map((x) => x.id).reverse(),
      }),
    ).tasks.length,
    2,
  );
  const refresh = { grant_type: "refresh_token", refresh_token };
  const rotated = await (await exchange(refresh)).json();
  assert.equal((await mcp(access_token)).status, 401);
  assert.equal((await mcp(rotated.access_token)).status, 200);
  assert.equal((await exchange(refresh)).status, 400);
  assert.equal((await mcp(rotated.access_token)).status, 401);
  const second = await issue();
  await db.exec(
    "update tryjunie_private.mcp_grants set access_until=now()-interval '1 second'",
  );
  assert.equal((await mcp(second.access_token)).status, 401);
  const third = await issue();
  assert.ok((await consent({ decision: "disconnect" })).ok);
  assert.equal((await mcp(third.access_token)).status, 401);
  assert.equal(
    (await exchange({ ...refresh, refresh_token: third.refresh_token })).status,
    400,
  );
});
