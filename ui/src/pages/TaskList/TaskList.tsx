import React, {
  useEffect,
  useReducer,
  useState,
  startTransition,
  useCallback,
  useRef,
} from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Calendar, Clipboard } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useSupabaseUser } from "@/lib/supabase/hooks/useSupabaseUser";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/use-toast";
import { Calendar as CalendarComponent } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import { ja } from "date-fns/locale";
import {
  closestCenter,
  DndContext,
  DragEndEvent,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { SortableTask } from "@/components/task";
import { Task, Category } from "@/types/task";
import { taskReducer } from "@/reducers/taskReducer";
import { useTaskEdit } from "@/hooks/useTaskEdit";
import { useTaskActions } from "@/hooks/useTaskActions";
import { CurrentTaskFooter } from "@/components/CurrentTaskFooter";
import { TaskContextType } from "@/contexts/TaskContext";
import { TaskProvider } from "@/contexts/TaskProvider";
import { formatTasksAsMarkdown } from "@/lib/formatTasksAsMarkdown";

const supabase = createClient();

const TaskList = () => {
  const { user } = useSupabaseUser();

  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const taskDate = selectedDate.toLocaleDateString("sv-SE", {
    timeZone: "Asia/Tokyo",
  });

  // 日付ごとに状態を分け、前日の取得や保存の応答を新しい一覧に反映させない。
  return (
    <DailyTasks
      key={`${user?.id}:${taskDate}`}
      selectedDate={selectedDate}
      taskDate={taskDate}
      setSelectedDate={setSelectedDate}
    />
  );
};

type Suggestion = Pick<Task, "title" | "category_id" | "estimated_minute">;

function DailyTasks({
  selectedDate,
  taskDate,
  setSelectedDate,
}: {
  selectedDate: Date;
  taskDate: string;
  setSelectedDate: (date: Date) => void;
}) {
  const { user } = useSupabaseUser();
  const [tasks, dispatch] = useReducer(taskReducer, []);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [attempt, retry] = useReducer((n: number) => n + 1, 0);
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [adding, setAdding] = useState(false);
  const savingOrder = useRef(false);
  const searchVersion = useRef(0);
  const [taskSuggestions, setTaskSuggestions] = useState<Suggestion[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [selectedSuggestionIndex, setSelectedSuggestionIndex] = useState(-1);
  const debounceTimeoutRef = useRef<number | null>(null);

  const { toast } = useToast();

  // フックを使用
  const taskEdit = useTaskEdit(dispatch);
  const taskActions = useTaskActions(dispatch);

  // 過去のタスク名を検索
  const searchTaskNames = useCallback(
    async (query: string, version: number) => {
      if (!query.trim() || !user?.id) {
        setTaskSuggestions([]);
        setShowSuggestions(false);
        return;
      }

      const { data, error } = await supabase
        .from("tasks")
        .select("title, category_id, estimated_minute")
        .eq("user_id", user.id)
        .ilike("title", `%${query}%`)
        .neq("title", query)
        .order("created_at", { ascending: false })
        .limit(5);

      if (version !== searchVersion.current) return;
      if (error) {
        console.error("Error searching task names:", error);
        return;
      }

      const uniqueSuggestions =
        data?.reduce(
          (
            acc: {
              title: string;
              category_id: string | null;
              estimated_minute: number | null;
            }[],
            task,
          ) => {
            const existing = acc.find((item) => item.title === task.title);
            if (!existing) {
              acc.push({
                title: task.title as string,
                category_id: task.category_id as string | null,
                estimated_minute: task.estimated_minute as number | null,
              });
            }
            return acc;
          },
          [],
        ) || [];
      setTaskSuggestions(uniqueSuggestions);
      setShowSuggestions(uniqueSuggestions.length > 0);
    },
    [user?.id],
  );

  // デバウンス付きの検索
  const debouncedSearch = useCallback(
    (query: string) => {
      if (debounceTimeoutRef.current) {
        clearTimeout(debounceTimeoutRef.current);
      }
      const version = ++searchVersion.current;
      debounceTimeoutRef.current = window.setTimeout(() => {
        searchTaskNames(query, version);
      }, 300);
    },
    [searchTaskNames],
  );

  // 最終タスクの終了時間を取得
  // tasksのうち、最も終了時間が遅いタスクの終了時間を取得
  const lastTaskEndTime = tasks.reduce<string | null>((latest, task) => {
    if (task.end_time) {
      const endTime = new Date(task.end_time);
      const latestTime = latest !== null ? new Date(latest) : null;
      return latestTime && latestTime > endTime ? latest : task.end_time;
    }
    return latest;
  }, null);

  // 現在実行中のタスクを取得（start_timeがあってend_timeがないタスク）
  const currentRunningTask = tasks.find(
    (task) => task.start_time && !task.end_time,
  );

  // ドラッグ&ドロップのセンサーを設定
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        delay: 500,
        tolerance: 5,
      },
    }),
  );

  // カテゴリを取得
  useEffect(() => {
    (async () => {
      const { data, error } = await supabase
        .from("categories")
        .select("*")
        .order("name", { ascending: true });

      if (error) {
        console.error("Error fetching categories:", error);
      } else if (data) {
        setCategories((data as unknown as Category[]) || []);
      }
    })();
  }, []);

  useEffect(() => {
    let active = true;
    setLoadState("loading");
    void (async () => {
      const { data, error } = await supabase
        .from("tasks")
        .select("*")
        .eq("task_date", taskDate)
        .order("start_time", { ascending: true, nullsFirst: true })
        .order("task_order", { ascending: true, nullsFirst: true })
        .order("created_at", { ascending: false })
        .order("id")
        .returns<Task[]>();

      if (!active) return;
      if (error || !data) {
        setLoadState("error");
        return;
      }
      dispatch({ type: "SET_TASKS", payload: data });
      setLoadState("ready");
    })();

    return () => {
      active = false;
      if (debounceTimeoutRef.current) clearTimeout(debounceTimeoutRef.current);
    };
  }, [taskDate, attempt]);

  // 完了予定時刻を計算
  const calculateEndTime = (minutes: number | null) => {
    if (!minutes) return null;
    const now = new Date();
    const endTime = new Date(now.getTime() + minutes * 60000);
    return endTime.toLocaleTimeString("ja-JP", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  };

  // 合計見積もり時間を計算
  const totalEstimatedMinutes = tasks.reduce((sum, task) => {
    // end_timeが設定されているタスクは除外
    if (task.end_time) return sum;
    return sum + (task.estimated_minute || 0);
  }, 0);

  // タスク繰り返し機能
  const handleRepeatTask = async (originalTask: Task) => {
    if (!user?.id) {
      toast({
        title: "Error",
        description: "User not authenticated",
        variant: "destructive",
      });
      return;
    }

    startTransition(async () => {
      // 同じ名前、同じカテゴリーで新しいタスクを作成
      const newTask = {
        title: originalTask.title,
        description: originalTask.description,
        user_id: user.id,
        estimated_minute: originalTask.estimated_minute,
        category_id: originalTask.category_id,
        task_date: taskDate,
      };

      const { data, error } = await supabase
        .from("tasks")
        .insert(newTask)
        .select();

      if (error) {
        toast({
          title: "Error",
          description: "Failed to repeat task",
          variant: "destructive",
        });
        console.error("Error repeating task:", error);
      } else {
        const createdTask = (data?.[0] as unknown as Task) || ({} as Task);

        // 新しく作成したタスクをリストに追加
        dispatch({
          type: "ADD_TASK",
          payload: createdTask,
        });

        // 新しいタスクを自動的に開始
        taskActions.handleTaskTimer(createdTask.id, "start");

        toast({
          title: "Success",
          description: `タスク "${originalTask.title}" を繰り返し作成し、開始しました`,
        });
      }
    });
  };

  // クリップボードにマークダウン形式でコピー
  const handleCopyToClipboard = async () => {
    if (tasks.length === 0) {
      toast({
        title: "コピー失敗",
        description: "コピーするタスクがありません",
        variant: "destructive",
      });
      return;
    }

    const markdown = formatTasksAsMarkdown(tasks);

    try {
      // navigator.clipboardが利用可能かチェック
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(markdown);
      } else {
        // フォールバック: 古いブラウザ向け
        const textArea = document.createElement("textarea");
        textArea.value = markdown;
        textArea.style.position = "fixed";
        textArea.style.left = "-999999px";
        textArea.style.top = "-999999px";
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        document.execCommand("copy");
        textArea.remove();
      }
      toast({
        title: "コピー完了",
        description: "タスクをマークダウン形式でコピーしました",
      });
    } catch (error) {
      console.error("Failed to copy to clipboard:", error);
      toast({
        title: "コピー失敗",
        description: "クリップボードへのコピーに失敗しました",
        variant: "destructive",
      });
    }
  };

  // 入力・候補のどちらからでも、保存中は同じフォームをロックする。
  const handleAddTask = async (suggestion?: Suggestion) => {
    const title = suggestion?.title ?? newTaskTitle;
    if (adding || loadState !== "ready" || !title.trim() || !user?.id) return;

    setAdding(true);
    searchVersion.current++;
    setShowSuggestions(false);
    setSelectedSuggestionIndex(-1);
    try {
      const { data, error } = await supabase
        .from("tasks")
        .insert({
          title,
          description: "",
          user_id: user.id,
          estimated_minute: suggestion?.estimated_minute ?? null,
          category_id: suggestion?.category_id ?? null,
          task_date: taskDate,
        })
        .select()
        .single<Task>();

      if (error || !data) {
        setShowSuggestions(!!suggestion);
        toast({
          title: "タスクを追加できませんでした",
          description: "もう一度お試しください。",
          variant: "destructive",
        });
        return;
      }
      dispatch({ type: "ADD_TASK", payload: data });
      setNewTaskTitle("");
      setTaskSuggestions([]);
    } finally {
      setAdding(false);
    }
  };

  // キー入力イベントを処理
  const handleNewTaskKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (adding || (e.repeat && e.key === "Enter")) return;
    if (showSuggestions) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedSuggestionIndex((prev) =>
          prev < taskSuggestions.length - 1 ? prev + 1 : 0,
        );
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedSuggestionIndex((prev) =>
          prev > 0 ? prev - 1 : taskSuggestions.length - 1,
        );
      } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
        e.preventDefault();
        if (selectedSuggestionIndex >= 0) {
          handleAddTask(taskSuggestions[selectedSuggestionIndex]);
        } else {
          handleAddTask();
        }
      } else if (e.key === "Escape") {
        setShowSuggestions(false);
        setSelectedSuggestionIndex(-1);
      }
    } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      handleAddTask();
    }
  };

  // 入力変更処理
  const handleTaskTitleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setNewTaskTitle(value);
    setSelectedSuggestionIndex(-1);
    setShowSuggestions(false);
    setTaskSuggestions([]);
    debouncedSearch(value);
  };

  // ドラッグ&ドロップの処理
  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;

    if (!over || active.id === over.id || savingOrder.current) return;
    const pending = tasks.filter((task) => !task.start_time);
    const from = pending.findIndex((task) => task.id === active.id);
    const to = pending.findIndex((task) => task.id === over.id);
    if (from < 0 || to < 0) return;

    const ordered = arrayMove(pending, from, to);
    savingOrder.current = true;
    dispatch({
      type: "REORDER_TASKS",
      payload: ordered.map((task, index) => ({
        ...task,
        task_order: index + 1,
      })),
    });
    try {
      const { error } = await supabase.rpc("reorder_pending_tasks", {
        p_date: taskDate,
        p_ids: ordered.map((task) => task.id),
      });
      if (error) {
        dispatch({ type: "REORDER_TASKS", payload: pending });
        toast({
          title: "並べ替えを保存できませんでした",
          description:
            error.code === "P0001"
              ? "タスクの状態が変わりました。一覧を再読み込みしてください。"
              : "元の順序に戻しました。通信状態を確認してお試しください。",
          variant: "destructive",
        });
      }
    } finally {
      savingOrder.current = false;
    }
  };

  // TaskContextの値を準備
  const taskContextValue: TaskContextType = {
    tasks,
    categories,
    lastTaskEndTime,
    currentRunningTask: currentRunningTask || null,
    taskEdit,
    taskActions: {
      ...taskActions,
      handleRepeatTask,
    },
  };

  return (
    <TaskProvider value={taskContextValue}>
      <div className="space-y-6 pb-20">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Button
              onClick={handleCopyToClipboard}
              variant="outline"
              size="sm"
              className="flex items-center gap-1"
              aria-label="タスクをマークダウン形式でクリップボードにコピー"
              title="タスク一覧をマークダウンチェックボックス形式でコピーします"
            >
              <Clipboard className="h-4 w-4" />
              マークダウンでコピー
            </Button>
            {totalEstimatedMinutes > 0 && (
              <p className="text-sm text-muted-foreground">
                完了予定: {calculateEndTime(totalEstimatedMinutes)}
              </p>
            )}
          </div>
          <div className="text-right">
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant={"outline"}
                  className="w-[240px] justify-start text-left font-normal"
                >
                  <Calendar className="mr-2 h-4 w-4" />
                  {format(selectedDate, "PPP", { locale: ja })}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="end">
                <CalendarComponent
                  mode="single"
                  selected={selectedDate}
                  required
                  onSelect={(date) => date && setSelectedDate(date)}
                  initialFocus
                  locale={ja}
                />
              </PopoverContent>
            </Popover>
          </div>
        </div>

        {/* クイックタスク追加フォーム */}
        <Card className="border-dashed border-2">
          <CardContent className="pt-6">
            <div className="flex gap-3">
              <div className="relative flex-1">
                <Input
                  placeholder="新しいタスク名を入力"
                  value={newTaskTitle}
                  readOnly={adding}
                  disabled={loadState !== "ready"}
                  onChange={handleTaskTitleChange}
                  onKeyDown={handleNewTaskKeyDown}
                  className="w-full"
                  onBlur={() => setShowSuggestions(false)}
                  onFocus={() => {
                    if (!adding && taskSuggestions.length > 0) {
                      setShowSuggestions(true);
                    }
                  }}
                />
                {showSuggestions && taskSuggestions.length > 0 && (
                  <div className="absolute top-full left-0 right-0 z-50 mt-1 bg-white border border-gray-200 rounded-md shadow-lg max-h-48 overflow-y-auto">
                    {taskSuggestions.map((suggestion, index) => (
                      <div
                        key={suggestion.title}
                        className={cn(
                          "px-3 py-2 cursor-pointer hover:bg-gray-100",
                          selectedSuggestionIndex === index &&
                            "bg-blue-50 text-blue-600",
                        )}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => handleAddTask(suggestion)}
                      >
                        {suggestion.title}
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <Button
                onClick={() => handleAddTask()}
                disabled={
                  adding || loadState !== "ready" || !newTaskTitle.trim()
                }
              >
                クイック追加
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>タスク一覧</CardTitle>
          </CardHeader>
          <CardContent>
            {loadState === "loading" ? (
              <p role="status">タスクを読み込み中...</p>
            ) : loadState === "error" ? (
              <div role="alert">
                タスクを取得できませんでした。
                <Button onClick={retry}>再試行</Button>
              </div>
            ) : (
              <div className="space-y-4">
                {tasks.length > 0 ? (
                  <DndContext
                    sensors={sensors}
                    collisionDetection={closestCenter}
                    onDragEnd={handleDragEnd}
                  >
                    <SortableContext
                      items={tasks.map((task) => task.id)}
                      strategy={verticalListSortingStrategy}
                    >
                      {tasks.map((task) => (
                        <SortableTask key={task.id} task={task} />
                      ))}
                    </SortableContext>
                  </DndContext>
                ) : (
                  <p className="text-center text-muted-foreground">
                    タスクが見つかりません
                  </p>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* 現在実行中のタスクフッター */}
      <CurrentTaskFooter
        currentTask={currentRunningTask || null}
        categories={categories}
        onTaskTimer={taskActions.handleTaskTimer}
        onPauseTask={taskActions.handlePauseTask}
      />
    </TaskProvider>
  );
}

export default TaskList;
