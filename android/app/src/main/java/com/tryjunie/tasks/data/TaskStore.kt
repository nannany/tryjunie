package com.tryjunie.tasks.data

import android.content.Context
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.tryjunie.tasks.domain.*
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.flow.first
import kotlinx.datetime.Clock
import kotlinx.datetime.LocalDate
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.util.UUID
import javax.inject.Inject

interface TaskStore {
    suspend fun categories(): List<Category>
    suspend fun getTasks(date: LocalDate): List<Task>
    suspend fun create(date: LocalDate, draft: TaskDraft): Task
    suspend fun edit(task: Task, draft: TaskDraft): Task
    suspend fun timer(task: Task, action: TimerAction): Task
    suspend fun delete(task: Task)
}

private val Context.localTasks by preferencesDataStore("local_tasks")

class LocalTaskStore @Inject constructor(@ApplicationContext context: Context) : TaskStore {
    private val store = context.localTasks

    override suspend fun categories() = listOf(Category("work", "仕事"), Category("home", "暮らし"),
        Category("study", "学習"), Category("other", "その他"))

    override suspend fun getTasks(date: LocalDate): List<Task> =
        Json.decodeFromString(store.data.first()[stringPreferencesKey(date.toString())] ?: "[]")

    private suspend fun change(date: LocalDate, transform: (List<Task>) -> List<Task>) {
        val key = stringPreferencesKey(date.toString())
        store.edit { data ->
            val tasks = Json.decodeFromString<List<Task>>(data[key] ?: "[]")
            data[key] = Json.encodeToString(transform(tasks))
        }
    }

    override suspend fun create(date: LocalDate, draft: TaskDraft): Task {
        val task = Task(UUID.randomUUID().toString(), draft.title, taskDate = date,
            createdAt = Clock.System.now()).edited(draft)
        change(date) { it + task }
        return task
    }

    override suspend fun edit(task: Task, draft: TaskDraft) = replace(task.edited(draft))

    override suspend fun timer(task: Task, action: TimerAction) =
        replace(task.transition(action, Clock.System.now()))

    private suspend fun replace(task: Task): Task {
        change(task.taskDate) { list ->
            check(list.any { it.id == task.id })
            list.map { if (it.id == task.id) task else it }
        }
        return task
    }

    override suspend fun delete(task: Task) {
        change(task.taskDate) { list -> list.filterNot { it.id == task.id } }
    }
}
