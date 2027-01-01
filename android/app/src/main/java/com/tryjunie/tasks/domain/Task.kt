package com.tryjunie.tasks.domain

import kotlinx.datetime.Instant
import kotlinx.datetime.LocalDate
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class Task(
    val id: String,
    val title: String,
    val description: String? = null,
    @SerialName("estimated_minute") val estimatedMinute: Int? = null,
    @SerialName("task_date") val taskDate: LocalDate,
    @SerialName("task_order") val taskOrder: Int? = null,
    @SerialName("category_id") val categoryId: String? = null,
    @SerialName("start_time") val startTime: Instant? = null,
    @SerialName("end_time") val endTime: Instant? = null,
    @SerialName("created_at") val createdAt: Instant
) {
    val running get() = startTime != null && endTime == null
    val done get() = endTime != null

    fun elapsed(now: Instant): Long =
        startTime?.let { ((endTime ?: now) - it).inWholeSeconds.coerceAtLeast(0) } ?: 0
}

@Serializable
data class Category(val id: String, val name: String)

data class TaskDraft(
    val title: String,
    val description: String,
    val minutes: String,
    val categoryId: String?
) {
    val valid get() = title.isNotBlank() &&
        (minutes.isEmpty() || minutes.toIntOrNull()?.let { it > 0 } == true)
}

enum class TimerAction { START, FINISH, RESET }

fun Task.edited(draft: TaskDraft): Task {
    require(draft.valid)
    return copy(title = draft.title.trim(), description = draft.description.trim(),
        estimatedMinute = draft.minutes.toIntOrNull(), categoryId = draft.categoryId)
}

fun Task.transition(action: TimerAction, now: Instant): Task = when (action) {
    TimerAction.START -> {
        require(!running && !done)
        copy(startTime = now)
    }
    TimerAction.FINISH -> {
        require(!done)
        copy(endTime = now)
    }
    TimerAction.RESET -> copy(startTime = null, endTime = null)
}
