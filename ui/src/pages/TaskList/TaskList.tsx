import React, {
  Suspense,
  useEffect,
  useReducer,
  useState,
  startTransition,
  useCallback,
  useRef,
} from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Calendar,
  Clipboard,
  ChevronLeft,
  ChevronRight,
  Plus,
} from "lucide-react";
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
import { format, addDays, isToday } from "date-fns";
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

  const [tasks, dispatch] = useReducer(taskReducer, []);
  const [categories, setCategories] = useState<Category[]>([]);

  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [selectedDate, setSelectedDate] = useState<Date | undefined>(
    new Date(),
  );
  const [dateOpen, setDateOpen] = useState(false);
  const completed = tasks.filter((task) => task.end_time).length;
  const [taskSuggestions, setTaskSuggestions] = useState<
    {
      title: string;
      category_id: string | null;
      estimated_minute: number | null;
    }[]
  >([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [selectedSuggestionIndex, setSelectedSuggestionIndex] = useState(-1);
  const debounceTimeoutRef = useRef<number | null>(null);

  const { toast } = useToast();

  // フックを使用
  const taskEdit = useTaskEdit(dispatch);
  const taskActions = useTaskActions(dispatch);

  // 過去のタスク名を検索
  const searchTaskNames = useCallback(
    async (query: string) => {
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
      debounceTimeoutRef.current = window.setTimeout(() => {
        searchTaskNames(query);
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

  // タスクを取得
  useEffect(() => {
    let cancelled = false;
    if (selectedDate) {
      (async (date: Date) => {
        const { data, error } = await supabase
          .from("tasks")
          .select("*")
          .eq(
            "task_date",
            convertDateStringToDate(
              date
                .toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" })
                .split(" ")[0],
            ),
          )
          .order("start_time", { ascending: true, nullsFirst: true })
          .order("task_order", { ascending: true, nullsFirst: true });

        if (cancelled) return;
        if (error) {
          console.error("Error fetching tasks:", error);
        } else if (data) {
          dispatch({
            type: "SET_TASKS",
            payload: (data as unknown as Task[]) || [],
          });
        }
      })(selectedDate);
    }
    return () => {
      cancelled = true;
    };
  }, [selectedDate]);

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

  // 2025/4/4 のような文字列をpostgresのdate型として扱える文字列(2025-04-04)に変換
  const convertDateStringToDate = (dateString: string) => {
    const [year, month, day] = dateString.split("/");
    return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  };

  // タスク繰り返し機能
  const handleRepeatTask = async (originalTask: Task) => {
    if (!selectedDate || !user?.id) {
      toast({
        title: "Error",
        description: "User not authenticated or date not selected",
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
        task_date: convertDateStringToDate(
          selectedDate
            .toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" })
            .split(" ")[0],
        ),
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

  // クイックタスク追加
  const handleAddTask = async () => {
    if (!newTaskTitle.trim()) {
      toast({
        title: "Validation Error",
        description: "Task title is required",
        variant: "destructive",
      });
      return;
    }

    if (!selectedDate) {
      toast({
        title: "Validation Error",
        description: "Please select a date",
        variant: "destructive",
      });
      return;
    }

    // ユーザー情報を取得
    const userId = user?.id;

    if (!userId) {
      toast({
        title: "Error",
        description: "User not authenticated",
        variant: "destructive",
      });
      return;
    }

    startTransition(async () => {
      // 新しいタスクを作成
      const newTask = {
        title: newTaskTitle,
        description: "",
        user_id: userId,
        estimated_minute: null,
        task_date: convertDateStringToDate(
          selectedDate
            .toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" })
            .split(" ")[0],
        ),
      };

      const { data, error } = await supabase
        .from("tasks")
        .insert(newTask)
        .select();

      if (error) {
        toast({
          title: "Error",
          description: "Failed to add task",
          variant: "destructive",
        });
        console.error("Error adding task:", error);
      } else {
        // 新しく追加されたタスクをリストの先頭に追加
        dispatch({
          type: "ADD_TASK",
          payload: (data?.[0] as unknown as Task) || ({} as Task),
        });

        // 入力フィールドをリセット
        setNewTaskTitle("");
      }
    });
  };

  // 提案を選択
  const selectSuggestion = async (suggestion: {
    title: string;
    category_id: string | null;
    estimated_minute: number | null;
  }) => {
    setShowSuggestions(false);
    setSelectedSuggestionIndex(-1);
    setNewTaskTitle("");

    // 提案されたタスク名で直接タスクを追加
    if (!selectedDate || !user?.id) return;

    startTransition(async () => {
      const newTask = {
        title: suggestion.title,
        description: "",
        user_id: user.id,
        estimated_minute: suggestion.estimated_minute,
        category_id: suggestion.category_id,
        task_date: convertDateStringToDate(
          selectedDate
            .toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" })
            .split(" ")[0],
        ),
      };

      const { data, error } = await supabase
        .from("tasks")
        .insert(newTask)
        .select();

      if (error) {
        toast({
          title: "Error",
          description: "Failed to add task",
          variant: "destructive",
        });
        console.error("Error adding task:", error);
      } else {
        dispatch({
          type: "ADD_TASK",
          payload: (data?.[0] as unknown as Task) || ({} as Task),
        });
      }
    });
  };

  // キー入力イベントを処理
  const handleNewTaskKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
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
          selectSuggestion(taskSuggestions[selectedSuggestionIndex]);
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
    debouncedSearch(value);
  };

  // ドラッグ&ドロップの処理
  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;

    if (over && active.id !== over.id) {
      const oldIndex = tasks.findIndex((task) => task.id === active.id);
      const newIndex = tasks.findIndex((task) => task.id === over.id);

      const newTasks = arrayMove(tasks, oldIndex, newIndex);
      dispatch({ type: "REORDER_TASKS", payload: newTasks });

      // over.id の taskを取得
      const overTask = tasks.find((task) => task.id === over.id);

      // データベースの順序を更新。 update_task_order 関数を呼び出す
      const { error } = await supabase.rpc("update_task_order", {
        p_id: active.id,
        p_user_id: overTask?.user_id,
        p_task_date: overTask?.task_date,
        p_task_order: overTask?.task_order,
      });

      if (error) {
        toast({
          title: "Error",
          description: "Failed to update task order",
          variant: "destructive",
        });
        console.error("Error updating task order:", error);
      }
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
      <div
        className={cn(
          "space-y-3 lg:space-y-6 pb-20",
          currentRunningTask &&
            "max-lg:pb-[calc(9rem+env(safe-area-inset-bottom))]",
        )}
      >
        <div className="flex items-center justify-between max-lg:flex-row-reverse max-lg:gap-2">
          <div className="flex items-center gap-2">
            <Button
              onClick={handleCopyToClipboard}
              variant="outline"
              size="sm"
              className="flex items-center gap-1 max-lg:h-11 max-lg:w-11 max-lg:bg-white"
              aria-label="タスクをマークダウン形式でクリップボードにコピー"
              title="タスク一覧をマークダウンチェックボックス形式でコピーします"
            >
              <Clipboard className="h-4 w-4" />
              <span className="hidden lg:inline">マークダウンでコピー</span>
            </Button>
            {totalEstimatedMinutes > 0 && (
              <p className="hidden lg:block text-sm text-muted-foreground">
                完了予定: {calculateEndTime(totalEstimatedMinutes)}
              </p>
            )}
          </div>
          <div className="text-right max-lg:flex max-lg:flex-1 max-lg:items-center max-lg:justify-between max-lg:rounded-xl max-lg:border max-lg:bg-white">
            <Button
              aria-label="前日"
              variant="ghost"
              className="lg:hidden h-11 w-11"
              onClick={() =>
                setSelectedDate((d) => addDays(d ?? new Date(), -1))
              }
            >
              <ChevronLeft />
            </Button>
            <Popover open={dateOpen} onOpenChange={setDateOpen}>
              <PopoverTrigger asChild>
                <Button
                  variant={"outline"}
                  className={cn(
                    "max-lg:flex-1 max-lg:h-11 max-lg:px-0 max-lg:gap-0 max-lg:border-0 max-lg:shadow-none max-lg:font-semibold lg:w-[240px] lg:justify-start text-left font-normal",
                    !selectedDate && "text-muted-foreground",
                  )}
                >
                  <Calendar className="mr-2 h-4 w-4 max-[360px]:hidden" />
                  {selectedDate ? (
                    <>
                      <span className="lg:hidden">
                        {isToday(selectedDate) ? "今日 · " : ""}
                        {format(selectedDate, "M月d日 (E)", { locale: ja })}
                      </span>
                      <span className="hidden lg:inline">
                        {format(selectedDate, "PPP", { locale: ja })}
                      </span>
                    </>
                  ) : (
                    <span>日付を選択</span>
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="end">
                <CalendarComponent
                  mode="single"
                  selected={selectedDate}
                  onSelect={(date) => {
                    if (date) {
                      setSelectedDate(date);
                      setDateOpen(false);
                    }
                  }}
                  initialFocus
                  locale={ja}
                />
              </PopoverContent>
            </Popover>
            <Button
              aria-label="翌日"
              variant="ghost"
              className="lg:hidden h-11 w-11"
              onClick={() =>
                setSelectedDate((d) => addDays(d ?? new Date(), 1))
              }
            >
              <ChevronRight />
            </Button>
          </div>
        </div>
        <section
          aria-label="進捗"
          className="lg:hidden rounded-2xl bg-indigo-600 text-white px-4 py-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="font-semibold text-xl tabular-nums">
                {completed} / {tasks.length}
              </span>{" "}
              <span className="text-xs">完了</span>
            </div>
            <div className="text-right text-sm">
              残り見積 <strong>{totalEstimatedMinutes}分</strong>
              {totalEstimatedMinutes > 0 &&
                selectedDate &&
                isToday(selectedDate) && (
                  <div className="text-xs text-indigo-100">
                    完了予定 {calculateEndTime(totalEstimatedMinutes)}
                  </div>
                )}
            </div>
          </div>
          <div className="h-1.5 rounded-full bg-white/25 mt-3">
            <div
              className="h-full rounded-full bg-white transition-all"
              style={{
                width: (completed / Math.max(tasks.length, 1)) * 100 + "%",
              }}
            />
          </div>
        </section>

        {/* クイックタスク追加フォーム */}
        <Card className="lg:border-dashed lg:border-2 max-lg:shadow-none">
          <CardContent className="pt-6 max-lg:p-1.5">
            <div className="flex gap-3">
              <div className="relative min-w-0 flex-1">
                <Input
                  placeholder="新しいタスク名を入力"
                  value={newTaskTitle}
                  onChange={handleTaskTitleChange}
                  onKeyDown={handleNewTaskKeyDown}
                  aria-label="新しいタスク名"
                  className="w-full max-lg:h-11 max-lg:text-base max-lg:shadow-none max-lg:border-0"
                  onBlur={() => {
                    // 少し遅延してから非表示にする（クリックイベントを処理するため）
                    setTimeout(() => setShowSuggestions(false), 200);
                  }}
                  onFocus={() => {
                    if (taskSuggestions.length > 0) {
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
                          "break-words px-3 py-2 cursor-pointer hover:bg-gray-100",
                          selectedSuggestionIndex === index &&
                            "bg-blue-50 text-blue-600",
                        )}
                        onClick={() => selectSuggestion(suggestion)}
                      >
                        {suggestion.title}
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <Button
                className="max-lg:h-11 max-lg:bg-indigo-600 max-lg:rounded-lg max-lg:px-3 max-lg:gap-1"
                onClick={handleAddTask}
                disabled={!newTaskTitle.trim()}
              >
                <Plus className="lg:hidden" />
                <span className="lg:hidden">追加</span>
                <span className="hidden lg:inline">クイック追加</span>
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card className="max-lg:bg-transparent max-lg:border-0 max-lg:shadow-none">
          <CardHeader className="max-lg:px-1 max-lg:pt-2 max-lg:pb-3">
            <CardTitle>タスク一覧</CardTitle>
          </CardHeader>
          <CardContent className="max-lg:p-0">
            <Suspense
              fallback={
                <p className="text-center text-muted-foreground">
                  タスクを読み込み中...
                </p>
              }
            >
              <div className="space-y-2.5 lg:space-y-4">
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
            </Suspense>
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
};

export default TaskList;
