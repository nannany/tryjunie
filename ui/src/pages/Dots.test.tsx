import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import Dots from "./Dots";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc }) }));
vi.mock("@/lib/supabase/hooks/useSupabaseUser", () => ({
  useSupabaseUser: () => ({ user: { id: "test" } }),
}));

describe("dots daily view", () => {
  let root: Root;
  let container: HTMLDivElement;
  const rows = [
    {
      id: "first",
      title: "作業",
      status: "running",
      estimated_minute: 20,
      active_seconds: 300,
    },
    {
      id: "second",
      title: "作業",
      status: "paused",
      estimated_minute: 10,
      active_seconds: 180,
    },
    {
      id: "done",
      title: "完了済み",
      status: "finished",
      estimated_minute: 30,
      active_seconds: 300,
    },
  ];
  const click = async (name: string) => {
    const button = Array.from(container.querySelectorAll("button")).find(
      (b) => (b.getAttribute("aria-label") || b.textContent) === name,
    );
    expect(button).toBeDefined();
    await act(async () => {
      button!.click();
    });
  };
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    rpc.mockReset().mockResolvedValue({ data: { tasks: rows } });
    container = document.createElement("div");
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  });
  it("starts in view mode and subtracts active time only for unfinished tasks", async () => {
    await act(async () => root.render(<Dots />));
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("dots_task_action", {
      p_action: "search_tasks_per_day",
      p_date: expect.stringMatching(/^\d{4}-\d\d-\d\d$/),
    });
    expect(container.textContent).toContain("22 分");
    expect(container.querySelector("form")).toBeNull();
  });
  it("uses the exact task id for duplicate titles, then refreshes after conflicts", async () => {
    await act(async () => root.render(<Dots />));
    await click("操作を表示");
    expect(
      container.querySelector('[aria-label="2番「作業」を再開"]'),
    ).toBeDisabled();
    rpc.mockResolvedValueOnce({ data: { error: "invalid_transition" } });
    await click("1番「作業」を中断");
    expect(rpc).toHaveBeenNthCalledWith(2, "dots_task_action", {
      p_action: "pause_task",
      p_id: "first",
    });
    expect(rpc).toHaveBeenCalledTimes(3);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "状態が変わった",
    );
  });
  it("does not report an authentication failure as an empty day", async () => {
    rpc.mockResolvedValueOnce({ data: { error: "access_denied" } });
    await act(async () => root.render(<Dots />));
    expect(container.textContent).toContain("取得できません");
    expect(container.textContent).not.toContain("この日のタスクはありません");
  });
});
