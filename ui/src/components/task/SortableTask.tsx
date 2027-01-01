import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Button } from "@/components/ui/button";
import {
  GripVertical,
  Trash2,
  CalendarCheck,
  Pause,
  ChevronDown,
  Clock3,
} from "lucide-react";
import React from "react";
import { TaskTimerButton } from "./TaskTimerButton";
import { TaskTitleField } from "./TaskTitleField";
import { TaskEstimatedTimeField } from "./TaskEstimatedTimeField";
import { StartTimeField } from "./StartTimeField";
import { EndTimeField } from "./EndTimeField";
import { TaskCategoryField } from "./TaskCategoryField";
import { TaskMetaInfo } from "./TaskMetaInfo";
import { Task } from "@/types/task";
import { useTaskContext } from "@/contexts/TaskContext";
import { getTodayDateString } from "@/lib/utils";

interface SortableTaskProps {
  task: Task;
}

const SortableTask = ({ task }: SortableTaskProps) => {
  // TaskContextから必要な値を取得
  const { taskEdit, taskActions, lastTaskEndTime, categories } =
    useTaskContext();
  const [expanded, setExpanded] = React.useState(false);
  const { attributes, listeners, setNodeRef, transform, transition } =
    useSortable({
      id: task.id,
    });

  const confirmDelete = () => {
    if (window.confirm("「" + task.title + "」を削除しますか？"))
      taskActions.handleDelete(task.id);
  };

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  // キーボードショートカットの処理
  const handleTaskKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    // 編集中の場合はショートカットを無効化
    if (taskEdit.editingField?.taskId === task.id) return;

    switch (e.key.toLowerCase()) {
      case "s": {
        if (!task.start_time) {
          e.preventDefault();
          taskActions.handleTaskTimer(task.id, "start");
        }
        break;
      }
      case "e": {
        if (task.start_time && !task.end_time) {
          e.preventDefault();
          taskActions.handleTaskTimer(task.id, "stop");
        }
        break;
      }
      case "d": {
        e.preventDefault();
        confirmDelete();
        break;
      }
      case "arrowup":
      case "arrowdown": {
        // 上下キーのデフォルト動作を防ぐ
        e.preventDefault();
        // 親コンポーネントにイベントを伝播させる
        e.stopPropagation();

        // 現在フォーカスされている要素を取得
        const currentFocus = document.activeElement;
        if (!currentFocus) return;

        // タスク要素を取得
        const taskElements = Array.from(
          document.querySelectorAll("[data-task-id]"),
        );
        const currentIndex = taskElements.indexOf(currentFocus as HTMLElement);

        if (currentIndex === -1) return;

        // 上下キーに応じて次のタスクを選択
        let nextIndex;
        if (e.key.toLowerCase() === "arrowup") {
          nextIndex = Math.max(0, currentIndex - 1);
        } else {
          nextIndex = Math.min(taskElements.length - 1, currentIndex + 1);
        }

        // 次のタスクにフォーカスを移動
        (taskElements[nextIndex] as HTMLElement).focus();
        break;
      }
    }
  };

  // カテゴリの色を取得
  const selectedCategory = categories.find(
    (cat) => cat.id === task.category_id,
  );
  const categoryColor = selectedCategory?.color || "#6b7280";

  // 今日の日付を取得（JST）
  const todayFormatted = getTodayDateString();

  // タスクが今日のものかどうか
  const isToday = task.task_date === todayFormatted;

  // タスクが完了しているかどうか
  const isCompleted = !!task.end_time;

  // タスクが実行中かどうか
  const isRunning = !!task.start_time && !task.end_time;

  return (
    <div
      ref={setNodeRef}
      style={{
        ...style,
        borderLeft: `4px solid ${categoryColor}`,
      }}
      className={`flex items-center lg:grid lg:grid-cols-[auto_auto_minmax(0,1fr)_auto] lg:gap-x-4 rounded-md border p-4 max-lg:flex-col max-lg:items-stretch max-lg:rounded-xl max-lg:p-2 max-lg:bg-white max-lg:shadow-sm max-lg:scroll-mb-36 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 ${
        isCompleted ? "bg-gray-50 lg:opacity-70" : ""
      }`}
      onKeyDown={handleTaskKeyDown}
      data-task-id={task.id}
      tabIndex={0}
    >
      <div className="flex min-w-0 items-center lg:contents gap-1">
        <div
          {...attributes}
          {...listeners}
          aria-label={task.title + "を並べ替え"}
          className="lg:row-span-2 flex h-11 w-6 shrink-0 items-center justify-center touch-none cursor-grab active:cursor-grabbing"
        >
          <GripVertical className="h-4 w-4" style={{ color: categoryColor }} />
        </div>

        <TaskTimerButton task={task} categoryColor={categoryColor} />

        <div className="min-w-0 flex-grow max-lg:pl-1 lg:col-start-3">
          <TaskTitleField
            task={task}
            categoryColor={categoryColor}
            isCompleted={isCompleted}
          />

          <div className="lg:hidden flex items-center gap-2 text-xs text-slate-500">
            <span className="inline-flex shrink-0 items-center gap-1">
              <Clock3 className="h-3.5 w-3.5" />
              {task.estimated_minute ? task.estimated_minute + "分" : "未設定"}
            </span>
            {isRunning && (
              <span className="shrink-0 text-indigo-700 font-medium">
                実行中
              </span>
            )}
            {isCompleted && <span className="shrink-0">完了</span>}
            {selectedCategory && (
              <span className="truncate" style={{ color: categoryColor }}>
                {selectedCategory.name}
              </span>
            )}
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="lg:hidden h-11 w-11 shrink-0 text-slate-500"
          aria-expanded={expanded}
          aria-controls={"detail-" + task.id}
          aria-label={task.title + "の詳細"}
          onClick={() => setExpanded(!expanded)}
        >
          <ChevronDown className={expanded ? "rotate-180" : ""} />
        </Button>
      </div>
      <div
        id={"detail-" + task.id}
        className={expanded ? "lg:contents" : "hidden lg:contents"}
      >
        <div className="lg:col-start-3 lg:row-start-2 flex gap-3 text-sm text-muted-foreground max-lg:flex-wrap max-lg:gap-2 max-lg:pt-3 max-lg:mt-2 max-lg:border-t max-lg:[&>*]:min-h-10 max-lg:[&>*]:max-w-full max-lg:[&>*]:content-center max-lg:[&>*]:bg-slate-50 max-lg:[&>*]:px-2 max-lg:[overflow-wrap:anywhere] lg:flex-wrap">
          <TaskEstimatedTimeField task={task} categoryColor={categoryColor} />

          <StartTimeField
            task={task}
            lastTaskEndTime={lastTaskEndTime}
            categoryColor={categoryColor}
          />

          <EndTimeField task={task} categoryColor={categoryColor} />

          <TaskCategoryField task={task} categories={categories} />

          <TaskMetaInfo task={task} categoryColor={categoryColor} />
        </div>
        <div className="lg:col-start-4 lg:row-start-1 lg:row-span-2 flex gap-2 items-center max-lg:mt-2 max-lg:justify-end max-lg:[&_button]:h-11 max-lg:[&_button]:w-11">
          {/* 中断ボタン：実行中のタスクのみ表示 */}
          {isRunning && (
            <Button
              size="icon"
              variant="outline"
              onClick={() => taskActions.handlePauseTask(task)}
              className="h-8 w-8 text-orange-500 hover:text-orange-700 hover:bg-orange-50"
              title="中断"
            >
              <Pause className="h-4 w-4" />
            </Button>
          )}
          {/* 今日に移動ボタン：完了していない＆今日以外のタスクに表示 */}
          {!isCompleted && !isToday && (
            <Button
              size="icon"
              variant="outline"
              onClick={() => taskActions.handleMoveToToday(task.id)}
              className="h-8 w-8 text-blue-500 hover:text-blue-700 hover:bg-blue-50"
              title="今日に移動"
            >
              <CalendarCheck className="h-4 w-4" />
            </Button>
          )}
          <Button
            size="icon"
            variant="outline"
            aria-label={task.title + "を削除"}
            onClick={confirmDelete}
            className="h-8 w-8 text-red-500 hover:text-red-700 hover:bg-red-50"
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
};

export default SortableTask;
