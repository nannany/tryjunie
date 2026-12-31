import {
  assertEquals,
  assertStringIncludes,
} from "https://deno.land/std@0.192.0/testing/asserts.ts";
import { post, withTaskApi } from "../_shared/test-api.ts";

Deno.test("updates only supplied fields and rejects invalid task changes", async () => {
  await withTaskApi(async ({ update, db }) => {
    const id = "1";
    const start_time = "2025-04-01T09:00:00Z";
    const end_time = "2025-04-01T10:00:00Z";
    for (
      const fields of [
        { title: "Updated Title" },
        { start_time },
        { end_time },
        { start_time, end_time },
        { start_time: null },
        { end_time: null },
      ]
    ) {
      const res = await post(update, { id, ...fields });
      assertEquals(res.status, 200);
      const json = await res.json();
      assertEquals(json.message, "Task updated successfully.");
      assertEquals(json.task.id, id);
      assertEquals(db.patch, fields);
      for (const [field, value] of Object.entries(fields)) {
        assertEquals(json.task[field], value);
      }
    }

    for (
      const [fields, detail] of [
        [{ title: "No ID" }, "id"],
        [{ id, title: 1 }, "title"],
        [{ id, estimated_minute: -1 }, "estimated_minute"],
        [{ id, task_date: "bad" }, "task_date"],
        [{ id, task_date: "2025-02-30" }, "task_date"],
        [{ id, start_time: "bad" }, "start_time must be a valid ISO"],
        [{ id, end_time: "bad" }, "end_time must be a valid ISO"],
        [
          { id, start_time: end_time, end_time: start_time },
          "end_time must be after start_time",
        ],
      ] as const
    ) {
      const response = await post(update, fields);
      assertEquals(response.status, 400);
      assertStringIncludes((await response.json()).details.join(" "), detail);
    }
    assertEquals((await post(update, { id })).status, 400);
    const missing = await post(update, { id: "missing", title: "A" });
    assertEquals(missing.status, 404);
    assertEquals(
      (await missing.json()).error,
      "Task not found or user does not have permission to update it.",
    );
    assertEquals((await post(update, { id }, "")).status, 400);
    assertEquals((await post(update, { id }, "unknown")).status, 404);
    assertEquals((await post(update, { id }, "inactive")).status, 403);
  });
});
