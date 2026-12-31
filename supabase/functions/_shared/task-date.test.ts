import { post, withTaskApi } from "./test-api.ts";
import {
  assertEquals,
  assertStringIncludes,
} from "https://deno.land/std@0.192.0/testing/asserts.ts";
import { todayInTokyo } from "./task-date.ts";

Deno.test("Tokyo dates across midnight and the UTC day boundary", () => {
  for (
    const [time, expected] of [
      ["2025-12-31T23:59:59+09:00", "2025-12-31"],
      ["2026-01-01T00:00:00+09:00", "2026-01-01"],
      ["2026-01-01T08:59:59+09:00", "2026-01-01"],
      ["2026-01-01T09:00:00+09:00", "2026-01-01"],
    ]
  ) {
    assertEquals(todayInTokyo(new Date(time)), expected);
  }
});

Deno.test("task date contract across create, update and search", async () => {
  await withTaskApi(async ({ create, update, search, db }) => {
    for (
      const date of [
        null,
        "",
        "2025-2-1",
        "2025-02-29",
        "2025-02-30",
        "2025-13-01",
        "bad",
      ]
    ) {
      for (
        const response of [
          await post(create, { title: "A", task_date: date }),
          await post(update, { id: "1", task_date: date }),
          await post(search, { date }),
        ]
      ) {
        assertEquals(response.status, 400);
        assertStringIncludes(await response.text(), "date");
      }
    }
    assertEquals(await post(search, {}).then((r) => r.status), 400);
    assertEquals((await post(create, { title: "A" })).status, 200);
    assertEquals(db.saved.task_date, todayInTokyo());
    const result = await post(search, { date: db.saved.task_date });
    assertEquals((await result.json()).tasks, [db.saved]);
    const leapDay = "2024-02-29";
    assertEquals(
      (await post(create, { title: "B", task_date: leapDay })).status,
      200,
    );
    assertEquals(db.saved.task_date, leapDay);
    assertEquals((await post(update, { id: "1", title: "C" })).status, 200);
    assertEquals(db.saved.task_date, leapDay);
    assertEquals(
      (await post(update, { id: "1", task_date: leapDay })).status,
      200,
    );
    assertEquals((await (await post(search, { date: leapDay })).json()).tasks, [
      db.saved,
    ]);
  });
});
