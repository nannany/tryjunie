package com.tryjunie.tasks.ui.screens

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material.icons.automirrored.filled.ExitToApp
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import com.tryjunie.tasks.domain.*
import com.tryjunie.tasks.ui.viewmodels.*
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.flow
import kotlinx.datetime.*

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TaskListScreen(auth: AuthViewModel?, vm: TaskListViewModel = hiltViewModel()) {
    val enabled = !vm.busy && auth?.busy != true
    val day = vm.date
    val tasks = vm.tasks
    val done = tasks.count { it.done }
    val clock = remember(tasks.any { it.running }) {
        val running = tasks.any { it.running }
        flow {
            while (running) {
                emit(Clock.System.now())
                delay(1000)
            }
        }
    }
    val now = clock.collectAsStateWithLifecycle(initialValue = Clock.System.now())
    val colors = MaterialTheme.colorScheme
    val scroll = rememberLazyListState()
    if (vm.editing) {
        BackHandler { if (!vm.busy) vm.close() }
        TaskEditor(vm)
        return
    }
    Scaffold(
        topBar = {
            TopAppBar(title = { Text("タスク") }, actions = {
                IconButton({ vm.load(day) }, enabled = enabled) {
                    Icon(Icons.Default.Refresh, "再読み込み")
                }
                if (auth != null) IconButton(auth::logout, enabled = enabled) {
                    Icon(Icons.AutoMirrored.Filled.ExitToApp, "ログアウト")
                }
            })
        },
        floatingActionButton = {
            if (enabled) ExtendedFloatingActionButton(
                onClick = { vm.open(null) },
                icon = { Icon(Icons.Default.Add, null) },
                text = { Text("タスクを追加") }
            )
        }
    ) { padding ->
        LazyColumn(
            Modifier.fillMaxSize().padding(padding),
            state = scroll,
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 104.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            item {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    IconButton({ vm.load(day.minus(1, DateTimeUnit.DAY)) }, enabled = enabled) {
                        Icon(Icons.AutoMirrored.Filled.KeyboardArrowLeft, "前日")
                    }
                    Text("${day.year}年${day.monthNumber}月${day.dayOfMonth}日",
                        Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
                    TextButton({ vm.load(today()) }, enabled = enabled && day != today()) { Text("今日") }
                    IconButton({ vm.load(day.plus(1, DateTimeUnit.DAY)) }, enabled = enabled) {
                        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, "翌日")
                    }
                }
                Card(colors = CardDefaults.cardColors(containerColor = colors.primaryContainer)) {
                    Column(Modifier.fillMaxWidth().padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Text(if (auth == null) "端末内に保存 · 同期なし" else "クラウド保存",
                            style = MaterialTheme.typography.labelMedium)
                        Text("$done / ${tasks.size} 件完了", style = MaterialTheme.typography.headlineMedium)
                        LinearProgressIndicator(
                            progress = { done.toFloat() / tasks.size.coerceAtLeast(1) },
                            modifier = Modifier.fillMaxWidth()
                        )
                        val total = tasks.sumOf { it.estimatedMinute?.toLong() ?: 0L }
                        val left = tasks.filterNot { it.done }.sumOf { it.estimatedMinute?.toLong() ?: 0L }
                        Text("見積もり $total 分　残り $left 分")
                    }
                }
                if (vm.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
                auth?.message?.let {
                    if (it.startsWith("ログアウト")) Text(it, color = colors.error)
                }
                vm.error?.let { Text(it, color = colors.error, modifier = Modifier.padding(12.dp)) }
                if (tasks.isEmpty() && !vm.busy && vm.error == null) {
                    Column(Modifier.fillMaxWidth().padding(vertical = 54.dp),
                        horizontalAlignment = Alignment.CenterHorizontally) {
                        Icon(Icons.Default.CheckCircle, null, Modifier.size(44.dp), tint = colors.primary)
                        Spacer(Modifier.height(12.dp))
                        Text("この日のタスクはありません", style = MaterialTheme.typography.titleMedium)
                        Text("＋ から予定を追加できます", color = colors.onSurfaceVariant)
                    }
                }
            }
            items(tasks, key = { it.id }, contentType = { it.done to it.running }) { task ->
                TaskCard(task, vm, enabled, now)
            }
        }
    }


}

@Composable
private fun TaskCard(task: Task, vm: TaskListViewModel, enabled: Boolean, now: State<Instant>) {
    val colors = MaterialTheme.colorScheme
    val category = vm.categories.find { it.id == task.categoryId }
    OutlinedCard(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(horizontal = 16.dp, vertical = 10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(listOfNotNull(category?.name, task.estimatedMinute?.let { "$it 分" })
                        .joinToString("  ·  ").ifEmpty { "見積もりなし" },
                        style = MaterialTheme.typography.labelMedium, color = colors.primary)
                    Text(task.title, style = MaterialTheme.typography.titleMedium,
                        textDecoration = if (task.done) TextDecoration.LineThrough else null)
                }
                IconButton({ vm.open(task) }, enabled = enabled) { Icon(Icons.Default.Edit, "編集") }
                IconButton({ vm.confirm(task) }, enabled = enabled) { Icon(Icons.Default.Delete, "削除") }
            }
            if (vm.confirming?.id == task.id) {
                BackHandler { if (enabled) vm.close() }
                Text("削除すると元に戻せません。", color = colors.error)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    TextButton(vm::close, enabled = enabled) { Text("キャンセル") }
                    Button({ vm.delete(task) }, enabled = enabled,
                        colors = ButtonDefaults.buttonColors(containerColor = colors.error)) { Text("削除") }
                }
            } else {
                if (!task.description.isNullOrBlank()) {
                    Text(task.description, color = colors.onSurfaceVariant)
                }
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (task.startTime != null) {
                        val seconds = task.elapsed(now.value)
                        Text("%02d:%02d:%02d".format(seconds / 3600, seconds / 60 % 60, seconds % 60),
                            Modifier.weight(1f), color = colors.primary)
                    } else Spacer(Modifier.weight(1f))
                    if (task.done) {
                        Text("完了")
                        TextButton({ vm.timer(task, TimerAction.RESET) }, enabled = enabled) {
                            Text("計測をリセット")
                        }
                    } else {
                        if (!task.running) OutlinedButton({ vm.timer(task, TimerAction.START) }, enabled = enabled) {
                            Text("開始")
                        }
                        Button({ vm.timer(task, TimerAction.FINISH) }, enabled = enabled) { Text("完了") }
                    }
                }
            }
        }
    }
}

@Composable
private fun TaskEditor(vm: TaskListViewModel) {
    val task = vm.selected
    var title by rememberSaveable { mutableStateOf(task?.title.orEmpty()) }
    var note by rememberSaveable { mutableStateOf(task?.description.orEmpty()) }
    var minutes by rememberSaveable { mutableStateOf(task?.estimatedMinute?.toString().orEmpty()) }
    var category by rememberSaveable { mutableStateOf(task?.categoryId) }
    var expanded by remember { mutableStateOf(false) }
    val draft = TaskDraft(title, note, minutes, category)
    Column(
        Modifier.fillMaxSize().safeDrawingPadding().imePadding()
            .verticalScroll(rememberScrollState()).padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Text(if (task == null) "タスクを追加" else "タスクを編集",
            style = MaterialTheme.typography.headlineMedium)
        Text(vm.date.toString())
        OutlinedTextField(title, { title = it }, modifier = Modifier.fillMaxWidth(), label = { Text("タイトル") },
            singleLine = true, enabled = !vm.busy)
        OutlinedTextField(minutes, { minutes = it }, modifier = Modifier.fillMaxWidth(), label = { Text("見積もり（分）") },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
            singleLine = true, enabled = !vm.busy,
            isError = minutes.isNotEmpty() && (minutes.toIntOrNull() ?: 0) <= 0)
        OutlinedTextField(note, { note = it }, modifier = Modifier.fillMaxWidth(), label = { Text("メモ") }, maxLines = 4, enabled = !vm.busy)
        Box {
            OutlinedButton({ expanded = true }, enabled = !vm.busy) {
                Text(vm.categories.find { it.id == category }?.name ?: "カテゴリなし")
                Icon(Icons.Default.ArrowDropDown, null)
            }
            DropdownMenu(expanded, { expanded = false }) {
                DropdownMenuItem({ Text("カテゴリなし") }, { category = null; expanded = false })
                vm.categories.forEach { item ->
                    DropdownMenuItem({ Text(item.name) }, { category = item.id; expanded = false })
                }
            }
        }
        vm.error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
            TextButton(vm::close, enabled = !vm.busy) { Text("キャンセル") }
            Spacer(Modifier.width(12.dp))
            Button({ vm.save(draft) }, enabled = draft.valid && !vm.busy) { Text("保存") }
        }
    }
}
