import { useCallback, useEffect, useRef, useState } from "react";
import { Bot, RefreshCw, Clock3, CheckCircle2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createClient } from "@/lib/supabase/client";
import { useSupabaseUser } from "@/lib/supabase/hooks/useSupabaseUser";
import { getTodayDateString } from "@/lib/utils";

const labels = {
  pending: "未着手",
  running: "実行中",
  paused: "中断中",
  finished: "完了",
};
type Entry = {
  id: string;
  title: string;
  status: keyof typeof labels;
  active_seconds: number;
  estimated_minute: number | null;
};
const operations = {
  start_task: "開始",
  pause_task: "中断",
  resume_task: "再開",
  finish_task: "完了",
};
type Action = keyof typeof operations;
const available: Record<Entry["status"], Action[]> = {
  pending: ["start_task"],
  running: ["pause_task", "finish_task"],
  paused: ["resume_task", "finish_task"],
  finished: [],
};
function remaining(t: Entry) {
  return t.status === "finished"
    ? 0
    : Math.max(0, (t.estimated_minute ?? 0) * 60 - t.active_seconds);
}
const client = createClient();

export default function Dots() {
  const { user } = useSupabaseUser();
  const [date, setDate] = useState(getTodayDateString);
  const [items, setItems] = useState<Entry[] | null>(null);
  const [stamp, setStamp] = useState("");
  const [message, setMessage] = useState("");
  const [problem, setProblem] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [title, setTitle] = useState("");
  const [minutes, setMinutes] = useState("");
  const request = useRef(0);
  const writing = useRef(false);
  const refresh = useCallback(async () => {
    const generation = ++request.current;
    setProblem("");
    setItems(null);
    try {
      const { data, error } = await client.rpc("dots_task_action", {
        p_action: "search_tasks_per_day",
        p_date: date,
      });
      if (generation !== request.current) return;
      if (error || !Array.isArray(data?.tasks)) throw new Error();
      setItems(data.tasks);
      setStamp(
        new Date().toLocaleTimeString("ja-JP", {
          timeZone: "Asia/Tokyo",
          hour12: false,
        }),
      );
    } catch {
      if (generation === request.current)
        setProblem(
          "取得できませんでした。ログイン状態を確認して再読み込みしてください。",
        );
    }
  }, [date]);
  useEffect(() => {
    setEditing(false);
    setMessage("");
    setTitle("");
    setMinutes("");
    void refresh();
    return () => {
      request.current++;
    };
  }, [refresh, user?.id]);

  async function save(entry?: Entry, action?: Action) {
    if (!user || !editing || !items || writing.current) return;
    writing.current = true;
    setBusy(true);
    setMessage("");
    setProblem("");
    let notice = "";
    try {
      if (entry && action) {
        const { data, error } = await client.rpc("dots_task_action", {
          p_action: action,
          p_id: entry.id,
        });
        if (error) throw new Error();
        if (data?.error === "pause_or_finish_running_task")
          notice = "先に実行中のタスクを中断または完了してください。";
        else if (data?.error)
          notice =
            "状態が変わったため操作できませんでした。一覧を確認してください。";
        else if (data?.task?.id !== entry.id) throw new Error();
        else setMessage(operations[action] + "しました。");
      } else {
        const { error } = await client.from("tasks").insert({
          user_id: user.id,
          task_date: date,
          title: title.trim(),
          estimated_minute: minutes ? Number(minutes) : null,
          description: "",
        });
        if (error) throw new Error();
        setTitle("");
        setMinutes("");
        setMessage("追加しました。");
      }
    } catch {
      notice =
        "保存結果を確認できませんでした。再操作の前に一覧を確認してください。";
    } finally {
      await refresh();
      if (notice)
        setProblem((prev) => [notice, prev].filter(Boolean).join(" "));
      writing.current = false;
      setBusy(false);
    }
  }
  const done = items?.filter((t) => t.status === "finished").length ?? 0;
  const left = Math.ceil(
    (items ?? []).reduce((sum, t) => sum + remaining(t), 0) / 60,
  );
  const unknown =
    items?.filter((t) => t.status !== "finished" && !t.estimated_minute)
      .length ?? 0;
  const running = items?.some((t) => t.status === "running");
  const today = getTodayDateString();
  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-10 text-slate-900">
      <header className="flex items-center justify-between gap-2">
        <h1 className="flex items-center gap-2 font-bold text-lg">
          <Bot className="text-indigo-600" />
          dots 用タスク一覧
        </h1>
        <Button
          variant="outline"
          className="h-11"
          disabled={busy}
          onClick={() => {
            setMessage("");
            void refresh();
          }}
        >
          <RefreshCw />
          更新
        </Button>
      </header>
      <section className="rounded-2xl bg-indigo-700 text-white p-4 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <input
            aria-label="対象日（日本時間）"
            type="date"
            className="min-w-0 rounded-lg p-2 bg-white text-slate-900"
            value={date}
            disabled={busy}
            onChange={(e) => {
              if (e.target.value && e.target.validity.valid)
                setDate(e.target.value);
            }}
          />
          <Button
            className="bg-white/15 hover:bg-white/25"
            disabled={busy || date === today}
            onClick={() => setDate(today)}
          >
            今日
          </Button>
        </div>
        {items && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="text-sm text-indigo-100">完了 / 全体</div>
                <strong className="text-2xl">
                  {done} / {items.length} 件
                </strong>
              </div>
              <div>
                <div className="text-sm text-indigo-100">残り見積もり</div>
                <strong className="text-2xl">{left} 分</strong>
              </div>
            </div>
            <div className="flex flex-wrap justify-between gap-1 text-xs text-indigo-100">
              <span>見積もり未設定 {unknown} 件</span>
              <span>{stamp} 更新（日本時間）</span>
            </div>
          </>
        )}
      </section>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">
          {date} {date === today ? "（今日）" : ""}
        </h2>
        <Button
          className="h-11 bg-white"
          variant="outline"
          disabled={busy || !items}
          aria-pressed={editing}
          onClick={() => setEditing(!editing)}
        >
          {editing ? "閲覧に戻る" : "操作を表示"}
        </Button>
      </div>
      {editing && (
        <form
          className="rounded-xl bg-white p-3 border space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (title.trim()) void save();
          }}
        >
          <Input
            aria-label="新しいタスク名"
            maxLength={512}
            required
            disabled={busy}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="新しいタスク名"
            className="h-11"
          />
          <div className="flex gap-2">
            <Input
              type="number"
              min={1}
              max={10080}
              step={1}
              aria-label="見積もり（分）"
              value={minutes}
              disabled={busy}
              onChange={(e) => setMinutes(e.target.value)}
              placeholder="見積もり（分）"
              className="h-11 min-w-0"
            />
            <Button
              className="h-11 bg-indigo-600"
              disabled={!title.trim() || busy}
            >
              <Plus />
              追加
            </Button>
          </div>
        </form>
      )}
      {problem && (
        <p role="alert" className="text-sm text-red-700">
          {problem}
        </p>
      )}
      <p role="status" className="text-sm text-slate-600">
        {busy ? "保存中…" : !items && !problem ? "読み込み中…" : message}
      </p>
      {items?.length === 0 && <p>この日のタスクはありません。</p>}
      <ol className="space-y-3">
        {items?.map((t, i) => {
          const active = t.status === "running";
          const over =
            !!t.estimated_minute && t.active_seconds > t.estimated_minute * 60;
          return (
            <li
              key={t.id}
              className={
                "rounded-xl border p-4 bg-white space-y-2 " +
                (active
                  ? "border-indigo-500 ring-1 ring-indigo-500"
                  : "border-slate-200")
              }
            >
              <div className="flex items-start gap-2">
                <span className="text-sm tabular-nums text-slate-500">
                  {i + 1}.
                </span>
                <h3 className="font-semibold min-w-0 flex-1 [overflow-wrap:anywhere]">
                  {t.title}
                </h3>
                <span
                  className={
                    "rounded-full px-2 py-1 whitespace-nowrap text-xs font-medium " +
                    (active
                      ? "bg-indigo-100 text-indigo-800"
                      : t.status === "paused"
                        ? "bg-amber-100 text-amber-900"
                        : "bg-slate-100 text-slate-600")
                  }
                >
                  {labels[t.status]}
                </span>
              </div>
              <div className="flex flex-wrap gap-2 items-center text-sm text-slate-600">
                {t.status === "finished" ? (
                  <CheckCircle2 size={16} />
                ) : (
                  <Clock3 size={16} />
                )}
                <span>
                  見積{" "}
                  {t.estimated_minute ? t.estimated_minute + "分" : "未設定"}
                </span>
                <span>
                  実績 {Math.floor(t.active_seconds / 60)}分
                  {t.active_seconds % 60}秒
                </span>
                {over && <span className="text-red-700">見積超過</span>}
              </div>
              {editing && available[t.status].length > 0 && (
                <div className="flex gap-2">
                  {available[t.status].map((a) => (
                    <Button
                      key={a}
                      className="flex-1 h-11"
                      variant={a === "finish_task" ? "outline" : "default"}
                      aria-label={`${i + 1}番「${t.title}」を${operations[a]}`}
                      disabled={
                        busy ||
                        (running && (a === "start_task" || a === "resume_task"))
                      }
                      onClick={() => void save(t, a)}
                    >
                      {operations[a]}
                    </Button>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <p className="text-xs leading-5 text-slate-500">
        実績は中断を除いた更新時点の時間です。残り見積もりには未設定のタスクを含みません。
      </p>
    </div>
  );
}
