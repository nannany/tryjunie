import { assertEquals } from "https://deno.land/std@0.192.0/testing/asserts.ts";
import { post, withTaskApi } from "../_shared/test-api.ts";

Deno.test("search by date, integration key and configuration", async () => {
  await withTaskApi(async ({ search, db, env }) => {
    const date = "2025-01-02";
    db.saved = { id: "1", title: "A", task_date: date };
    const found = await post(search, { date });
    assertEquals(found.status, 200);
    assertEquals(await found.json(), { tasks: [db.saved] });
    const empty = await post(search, { date: "2025-01-03" });
    assertEquals(empty.status, 200);
    assertEquals(await empty.json(), { tasks: [] });

    async function check(response: Response, status: number, error: string) {
      assertEquals(response.status, status);
      assertEquals((await response.json()).error, error);
    }
    await check(
      await post(search, {}),
      400,
      "Missing or invalid date parameter",
    );
    await check(
      await post(search, { date: "bad" }),
      400,
      "Invalid date format",
    );
    await check(
      await post(search, { date }, ""),
      400,
      "x-integration-id header is missing",
    );
    await check(
      await post(search, { date }, "unknown"),
      404,
      "Integration key not found.",
    );
    await check(
      await post(search, { date }, "inactive"),
      403,
      "Integration key is inactive.",
    );
    await check(
      await search(new Request("http://localhost/")),
      405,
      "Method not allowed",
    );
    delete env.SUPABASE_URL;
    await check(
      await post(search, { date }),
      500,
      "Server configuration error.",
    );
  });
});
