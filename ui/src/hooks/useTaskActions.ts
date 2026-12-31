import React from "react";
import { createClient } from "@/lib/supabase/client";
import { useToast } from "@/components/ui/use-toast";
import { TaskAction, Task } from "@/types/task";
import { getTodayDateString } from "@/lib/utils";

const supabase = createClient();

export const useTaskActions = (dispatch: React.Dispatch<TaskAction>) => {
  const { toast } = useToast();

  // タスクを削除
  const handleDelete = async (taskId: string) => {
    const { error } = await supabase.from("tasks").delete().eq("id", taskId);

    if (error) {
      toast({
        title: "Error",
        description: "Failed to delete task",
        variant: "destructive",
      });
      console.error("Error deleting task:", error);
    } else {
      // ローカル状態から削除したタスクを除外
      dispatch({ type: "DELETE_TASK", payload: taskId });
    }
  };

  // タスクの開始/停止を処理
  const handleTaskTimer = async (
    taskId: string,
    action: "start" | "stop" | "complete",
  ) => {
    const updateData: any = {};

    if (action === "start") {
      updateData.start_time = new Date().toISOString();
    } else if (action === "stop") {
      updateData.end_time = new Date().toISOString();
    }

    const { error } = await supabase
      .from("tasks")
      .update(updateData)
      .eq("id", taskId);

    if (error) {
      toast({
        title: "Error",
        description: `Failed to ${action} task`,
        variant: "destructive",
      });
      console.error(`Error ${action}ing task:`, error);
    } else {
      dispatch({ type: "UPDATE_TASK", payload: { id: taskId, ...updateData } });
    }
  };

  // タスクを今日に移動
  const handleMoveToToday = async (taskId: string) => {
    const taskDate = getTodayDateString();

    const { error } = await supabase
      .from("tasks")
      .update({ task_date: taskDate })
      .eq("id", taskId);

    if (error) {
      toast({
        title: "Error",
        description: "Failed to move task to today",
        variant: "destructive",
      });
      console.error("Error moving task to today:", error);
    } else {
      // ローカル状態から削除（画面から消す）
      // 注：タスクは別の日付に移動しただけなので、データベースからは削除されていません。
      // 現在表示している日付から消すため、DELETE_TASkアクションを使用します。
      dispatch({ type: "DELETE_TASK", payload: taskId });

      toast({
        title: "Success",
        description: "タスクを今日に移動しました",
      });
    }
  };

  // タスクを中断
  const handlePauseTask = async (task: Task) => {
    const { data, error } = await supabase
      .rpc("pause_task", { p_id: task.id })
      .returns<{ end_time: string; task: Task }>();
    if (error || !data || !("task" in data) || !data.task) {
      toast({
        title: "Error",
        description:
          "タスクを中断できませんでした。一覧を再読み込みしてください。",
        variant: "destructive",
      });
      return;
    }

    dispatch({
      type: "UPDATE_TASK",
      payload: { id: task.id, end_time: data.end_time },
    });
    dispatch({ type: "ADD_TASK", payload: data.task });

    toast({
      title: "Success",
      description: `タスク "${task.title}" を中断しました`,
    });
  };

  return {
    handleDelete,
    handleTaskTimer,
    handleMoveToToday,
    handlePauseTask,
  };
};
