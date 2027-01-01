package com.tryjunie.tasks

import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.lifecycle.SavedStateHandle
import androidx.test.core.app.ApplicationProvider
import com.tryjunie.tasks.data.LocalTaskStore
import com.tryjunie.tasks.ui.screens.TaskListScreen
import com.tryjunie.tasks.ui.theme.TaskManagementTheme
import com.tryjunie.tasks.ui.viewmodels.TaskListViewModel
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w412dp-h900dp")
class LocalWorkflowTest {
    @get:Rule val compose = createComposeRule()

    @Test fun createEditReloadCompleteDelete(): Unit = with(compose) {
        val store = LocalTaskStore(ApplicationProvider.getApplicationContext())
        lateinit var model: TaskListViewModel
        runOnIdle { model = TaskListViewModel(store, SavedStateHandle()) }
        setContent { TaskManagementTheme(dynamicColor = false) { TaskListScreen(null, model) } }

        fun ready() {
            val deadline = System.nanoTime() + 15_000_000_000L
            while (model.busy) {
                check(System.nanoTime() < deadline)
                org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
                Thread.sleep(10)
            }
            mainClock.advanceTimeBy(300)
            waitForIdle()
            check(model.error == null)
        }

        ready()
        onNodeWithText("タスクを追加", useUnmergedTree = true).performClick()
        onNodeWithText("保存").assertIsNotEnabled()
        onNodeWithText("タイトル").performTextInput("散歩")
        onNodeWithText("見積もり（分）").performTextInput("20")
        onNodeWithText("保存").performClick()
        ready()
        onNodeWithText("散歩").assertExists()
        onNodeWithContentDescription("編集").performClick()
        onNodeWithText("散歩").performTextReplacement("買い物")
        onNodeWithText("保存").performClick()
        ready()
        onNodeWithContentDescription("翌日").performClick()
        ready()
        onNodeWithText("買い物").assertDoesNotExist()
        onNodeWithContentDescription("前日").performClick()
        ready()
        onNodeWithText("買い物").assertExists()
        onNodeWithText("開始").performClick()
        ready()
        onNodeWithText("完了").performClick()
        ready()
        onNodeWithText("1 / 1 件完了").assertExists()
        onNodeWithContentDescription("削除").performClick()
        onNodeWithText("削除").performClick()
        ready()
        onNodeWithText("この日のタスクはありません").assertExists()
    }
}
