import { assertEquals } from "https://deno.land/std@0.192.0/testing/asserts.ts";

type Handler = (request: Request) => Promise<Response>;

export async function withTaskApi(
  run: (api: {
    create: Handler;
    update: Handler;
    search: Handler;
    env: Record<string, string>;
    db: { saved: Record<string, unknown>; patch: unknown };
  }) => Promise<void>,
) {
  const { serve } = Deno;
  const { get } = Deno.env;
  const originalFetch = globalThis.fetch;
  const handlers: Handler[] = [];
  const env: Record<string, string> = {
    SUPABASE_URL: "http://localhost:54321",
    SUPABASE_ANON_KEY: "test",
    SUPABASE_SERVICE_ROLE_KEY: "test",
    X_SUPABASE_JWT_SECRET: "test-secret-for-local-handler-tests",
  };
  const db = {
    saved: {} as Record<string, unknown>,
    patch: undefined as unknown,
  };
  try {
    // Keep the real Supabase query builder and intercept only HTTP requests.
    Deno.serve = ((handler: Handler) => {
      handlers.push(handler);
    }) as unknown as typeof serve;
    Deno.env.get = (name) => env[name];
    globalThis.fetch = async (input, init) => {
      const req = new Request(input, init);
      const url = new URL(req.url);
      const params = url.searchParams;
      if (url.pathname.endsWith("/integration_keys")) {
        const key = params.get("key");
        if (key === "eq.unknown") {
          return Response.json({ code: "PGRST116", message: "Not found" }, {
            status: 406,
          });
        }
        return Response.json({
          user_id: "test-user",
          is_active: key !== "eq.inactive",
        });
      }
      assertEquals(url.pathname, "/rest/v1/tasks");
      if (req.method === "GET") {
        assertEquals(params.get("user_id"), "eq.test-user");
        const match = params.get("task_date") === "eq." + db.saved.task_date;
        return Response.json(match ? [db.saved] : null);
      }
      const fields = await req.json();
      if (req.method === "PATCH") {
        assertEquals(params.get("user_id"), "eq.test-user");
        if (params.get("id") === "eq.missing") {
          return Response.json({ code: "PGRST116", message: "No rows found" }, {
            status: 406,
          });
        }
        db.patch = fields;
      }
      db.saved = { id: "1", ...db.saved, ...fields };
      return Response.json(db.saved);
    };
    await import("../task-management/index.ts");
    await import("../update-task/index.ts");
    await import("../search-tasks-per-day/index.ts");
    const [create, update, search] = handlers;
    await run({ create, update, search, env, db });
  } finally {
    Deno.serve = serve;
    Deno.env.get = get;
    globalThis.fetch = originalFetch;
  }
}

export function post(handler: Handler, body: object, key = "test") {
  return handler(
    new Request("http://localhost/", {
      method: "POST",
      headers: key ? { "x-integration-id": key } : {},
      body: JSON.stringify(body),
    }),
  );
}
