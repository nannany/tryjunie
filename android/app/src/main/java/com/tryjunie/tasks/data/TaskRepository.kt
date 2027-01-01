package com.tryjunie.tasks.data

import com.tryjunie.tasks.domain.*
import io.github.jan.supabase.gotrue.Auth
import io.github.jan.supabase.postgrest.Postgrest
import io.github.jan.supabase.postgrest.query.Order
import kotlinx.datetime.Clock
import kotlinx.datetime.Instant
import kotlinx.datetime.LocalDate
import kotlinx.serialization.json.*
import javax.inject.Inject
import javax.inject.Singleton

internal fun TaskDraft.fields() = buildJsonObject {
    require(valid)
    put("title", title.trim())
    put("description", description.trim())
    put("estimated_minute", minutes.toIntOrNull())
    put("category_id", categoryId)
}

internal fun timerFields(task: Task, action: TimerAction, now: Instant) = buildJsonObject {
    val next = task.transition(action, now)
    if (action != TimerAction.FINISH) put("start_time", next.startTime?.toString())
    if (action != TimerAction.START) put("end_time", next.endTime?.toString())

}

@Singleton
class TaskRepository @Inject constructor(
    private val postgrest: Postgrest,
    private val auth: Auth
) : TaskStore {
    private val userId get() = requireNotNull(auth.currentUserOrNull()).id
    private val tasks get() = postgrest["tasks"]

    override suspend fun categories() = postgrest["categories"].select {
        order("name", Order.ASCENDING)
    }.decodeList<Category>()

    override suspend fun getTasks(date: LocalDate) = tasks.select {
        filter {
            eq("user_id", userId)
            eq("task_date", date.toString())
        }
        order("created_at", Order.ASCENDING)
    }.decodeList<Task>().sortedBy { it.taskOrder ?: Int.MAX_VALUE }

    override suspend fun create(date: LocalDate, draft: TaskDraft): Task {
        val body = buildJsonObject {
            draft.fields().forEach { (key, value) -> put(key, value) }
            put("user_id", userId)
            put("task_date", date.toString())
        }
        return tasks.insert(body) { select() }.decodeSingle<Task>()
    }

    override suspend fun edit(task: Task, draft: TaskDraft) = update(task, draft.fields())

    override suspend fun timer(task: Task, action: TimerAction) =
        update(task, timerFields(task, action, Clock.System.now()))

    private suspend fun update(task: Task, body: JsonObject) = tasks.update(body) {
        filter {
            eq("id", task.id)
            eq("user_id", userId)
        }
        select()
    }.decodeSingle<Task>()

    override suspend fun delete(task: Task) {
        tasks.delete {
            filter {
                eq("id", task.id)
                eq("user_id", userId)
            }
            select()
        }.decodeSingle<Task>()
    }
}
