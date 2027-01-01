package com.tryjunie.tasks.ui.viewmodels

import androidx.compose.runtime.*
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.tryjunie.tasks.data.TaskStore
import com.tryjunie.tasks.domain.*
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.datetime.*
import javax.inject.Inject

fun today() = Clock.System.todayIn(TimeZone.currentSystemDefault())

@HiltViewModel
class TaskListViewModel @Inject constructor(
    private val store: TaskStore,
    private val saved: SavedStateHandle
) : ViewModel() {
    var date by mutableStateOf(saved.get<String>("date")?.let { LocalDate.parse(it) } ?: today())
        private set
    var tasks by mutableStateOf(emptyList<Task>())
        private set
    var categories by mutableStateOf(emptyList<Category>())
        private set
    var busy by mutableStateOf(false)
        private set
    var error by mutableStateOf<String?>(null)
        private set
    var editing by mutableStateOf(false)
        private set
    var selected by mutableStateOf<Task?>(null)
        private set
    var confirming by mutableStateOf<Task?>(null)
        private set

    init { load(date) }

    private fun request(message: String, work: suspend () -> Unit) {
        if (busy) return
        busy = true
        error = null
        viewModelScope.launch {
            try {
                work()
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                error = message
            } finally {
                busy = false
            }
        }
    }

    fun load(day: LocalDate) = request("読み込めませんでした。接続を確認してください。") {
        confirming = null
        if (day != date) tasks = emptyList()
        date = day
        saved["date"] = day.toString()
        tasks = store.getTasks(day)
        categories = store.categories()
    }

    fun open(task: Task?) {
        confirming = null
        selected = task
        editing = true
        error = null
    }

    fun confirm(task: Task) {
        confirming = task
        error = null
    }

    fun close() {
        editing = false
        confirming = null
        selected = null
        error = null
    }

    fun save(draft: TaskDraft) = request("保存できませんでした。接続を確認してください。") {
        val task = selected
        if (task == null) tasks = tasks + store.create(date, draft)
        else replace(store.edit(task, draft))
        close()
    }

    fun timer(task: Task, action: TimerAction) = request("計測状態を変更できませんでした。") {
        replace(store.timer(task, action))
    }

    private fun replace(task: Task) {
        tasks = tasks.map { if (it.id == task.id) task else it }
    }

    fun delete(task: Task) = request("削除できませんでした。") {
        store.delete(task)
        tasks = tasks.filterNot { it.id == task.id }
        close()
    }
}
