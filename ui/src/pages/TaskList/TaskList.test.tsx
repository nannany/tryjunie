import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import TaskList from "./TaskList";
import type { Task } from "@/types/task";

const db = vi.hoisted(() => ({
  load: vi.fn(),
  insert: vi.fn(),
  rpc: vi.fn(),
  suggestions: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    rpc: db.rpc,
    from: (table: string) => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order:
        table === "categories"
          ? () => ({ data: [] })
          : vi.fn().mockReturnThis(),
      returns: db.load,
      ilike: vi.fn().mockReturnThis(),
      neq: vi.fn().mockReturnThis(),
      limit: db.suggestions,
      insert: (task: Task) => ({
        select: () => ({ single: () => db.insert(task) }),
      }),
    }),
  }),
}));
vi.mock("@/lib/supabase/hooks/useSupabaseUser", () => ({
  useSupabaseUser: () => ({ user: { id: "user" } }),
}));
vi.mock("@/components/ui/use-toast", () => ({
  useToast: () => ({ toast: db.toast }),
}));
vi.mock("@/components/ui/popover", () => {
  const container = ({ children }: React.PropsWithChildren) => children;
  return {
    Popover: container,
    PopoverContent: container,
    PopoverTrigger: container,
  };
});
vi.mock("@/components/ui/calendar", () => ({
  Calendar: ({ onSelect }: { onSelect: (date: Date) => void }) => (
    <button onClick={() => onSelect(new Date("2020-01-01T12:00:00Z"))}>
      別の日
    </button>
  ),
}));
vi.mock("@/components/task", () => ({
  SortableTask: ({ task }: { task: Task }) => (
    <div data-testid="row">{task.title}</div>
  ),
}));
vi.mock("@dnd-kit/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@dnd-kit/core")>()),
  DndContext: ({
    children,
    onDragEnd,
  }: React.PropsWithChildren<{ onDragEnd: (event: object) => void }>) => (
    <>
      <button
        onClick={() => onDragEnd({ active: { id: "C" }, over: { id: "A" } })}
      >
        先頭へ
      </button>
      {children}
    </>
  ),
}));

function delayed() {
  let finish!: (value: object) => void;
  const result = new Promise<object>((resolve) => {
    finish = resolve;
  });
  return { result, finish };
}

const row = (title: string) => ({ id: title, title, start_time: null });
const input = () => screen.getByPlaceholderText("新しいタスク名を入力");
const enter = () => fireEvent.keyDown(input(), { key: "Enter" });
const typeTitle = (value: string) =>
  fireEvent.change(input(), { target: { value } });
const changeDay = () => fireEvent.click(screen.getByText("別の日"));

beforeEach(() => {
  vi.resetAllMocks();
  db.load.mockResolvedValue({ data: [] });
  db.suggestions.mockResolvedValue({ data: [] });
});

it("ignores late responses and retries the selected date after an error", async () => {
  const first = delayed();
  db.load
    .mockReturnValueOnce(first.result)
    .mockResolvedValueOnce({ error: true })
    .mockResolvedValueOnce({ data: [row("B")] });
  render(<TaskList />);
  changeDay();
  fireEvent.click(await screen.findByText("再試行"));
  await screen.findByText("B");
  await act(async () => first.finish({ data: [row("A")] }));
  expect(screen.queryByText("A")).toBeNull();
  expect(screen.getByText("B")).toBeVisible();
});

it("locks Enter and click during an insert, keeps the failed draft and isolates a late retry", async () => {
  const first = delayed();
  const retry = delayed();
  db.insert.mockReturnValueOnce(first.result).mockReturnValueOnce(retry.result);
  db.load.mockResolvedValueOnce({ data: [row("previous")] });
  render(<TaskList />);
  await screen.findByText("previous");
  typeTitle("draft");
  enter();
  enter();
  fireEvent.click(screen.getByText("クイック追加"));
  expect(input()).toHaveAttribute("readonly");
  expect(db.insert).toHaveBeenCalledTimes(1);
  await act(async () => first.finish({ error: true }));
  expect(input()).toHaveValue("draft");
  enter();
  changeDay();
  expect(screen.queryByText("previous")).toBeNull();
  await screen.findByText("タスクが見つかりません");
  await act(async () => retry.finish({ data: row("draft") }));
  expect(screen.queryByText("draft")).toBeNull();
  expect(db.insert).toHaveBeenCalledTimes(2);
});

it("retries a suggestion with its category and estimate", async () => {
  const suggestion = {
    title: "meeting",
    category_id: "work",
    estimated_minute: 15,
  };
  db.suggestions.mockResolvedValue({ data: [suggestion] });
  db.insert
    .mockResolvedValueOnce({ error: true })
    .mockResolvedValueOnce({ data: row("meeting") });
  render(<TaskList />);
  await screen.findByText("タスクが見つかりません");
  typeTitle("meet");
  fireEvent.click(await screen.findByText("meeting"));
  await waitFor(() => expect(db.toast).toHaveBeenCalled());
  fireEvent.click(await screen.findByText("meeting"));
  expect(await screen.findByTestId("row")).toHaveTextContent("meeting");
  expect(db.insert).toHaveBeenLastCalledWith(
    expect.objectContaining(suggestion),
  );
  expect(input()).toHaveValue("");
});

it("persists C,A,B and rolls back a rejected move", async () => {
  const save = delayed();
  db.load.mockResolvedValue({ data: ["A", "B", "C"].map(row) });
  db.rpc.mockReturnValue(save.result);
  render(<TaskList />);
  fireEvent.click(await screen.findByText("先頭へ"));
  const titles = () => screen.getAllByTestId("row").map((el) => el.textContent);
  expect(titles()).toEqual(["C", "A", "B"]);
  expect(db.rpc).toHaveBeenCalledWith(
    "reorder_pending_tasks",
    expect.objectContaining({
      p_ids: ["C", "A", "B"],
    }),
  );
  await act(async () => save.finish({ error: true }));
  expect(titles()).toEqual(["A", "B", "C"]);
  expect(db.toast).toHaveBeenCalled();
});

it("only ends a running task after pause succeeds and ignores completion on another day", async () => {
  const running = { ...row("running"), start_time: new Date().toISOString() };
  db.load.mockResolvedValueOnce({ data: [running] });
  const save = delayed();
  db.rpc
    .mockReturnValueOnce({ returns: () => ({ error: true }) })
    .mockReturnValueOnce({ returns: () => save.result });
  render(<TaskList />);
  fireEvent.click(await screen.findByText("中断"));
  await waitFor(() => expect(db.toast).toHaveBeenCalled());
  expect(screen.getAllByTestId("row")).toHaveLength(1);
  fireEvent.click(screen.getByText("中断"));
  expect(db.rpc).toHaveBeenCalledWith("pause_task", { p_id: "running" });
  changeDay();
  await screen.findByText("タスクが見つかりません");
  await act(async () =>
    save.finish({
      data: { task: row("next"), end_time: new Date().toISOString() },
    }),
  );
  expect(screen.queryByTestId("row")).toBeNull();
});
