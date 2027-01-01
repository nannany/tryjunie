package com.tryjunie.tasks

import com.tryjunie.tasks.data.fields
import com.tryjunie.tasks.data.timerFields
import com.tryjunie.tasks.domain.*
import kotlinx.datetime.Instant
import kotlinx.datetime.LocalDate
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.*
import org.junit.Assert.*
import org.junit.Test
import kotlin.time.Duration.Companion.seconds

class TaskTest {
    private val now = Instant.parse("2026-04-01T15:00:00Z")
    private val day = LocalDate.parse("2026-04-02")
    private val task = Task("id", "朝食", taskDate = day, createdAt = now)
    private val draft = TaskDraft("  買い物  ", "  野菜 ", "15", "home")

    @Test fun rejectInvalidInput() {
        assertFalse(draft.copy(title = " ").valid)
        for (input in listOf("-1", "0", "1.5", "2147483648", "分")) {
            assertFalse(draft.copy(minutes = input).valid)
        }
        assertTrue(draft.copy(minutes = "").valid)
    }

    @Test fun editingKeepsTimerAndDate() {
        val edited = task.copy(startTime = now).edited(draft)
        assertEquals("買い物", edited.title)
        assertEquals("野菜", edited.description)
        assertEquals(15, edited.estimatedMinute)
        assertEquals(day, edited.taskDate)
        assertTrue(edited.running)
        assertEquals(edited, Json.decodeFromString<Task>(Json.encodeToString(edited)))
    }

    @Test fun cloudUpdatesClearOptionalFields() {
        val body = draft.copy(minutes = "", categoryId = null).fields()
        assertEquals(JsonNull, body["estimated_minute"])
        assertEquals(JsonNull, body["category_id"])
        assertFalse(body.containsKey("start_time"))
        assertEquals(JsonPrimitive(15), draft.fields()["estimated_minute"])
    }

    @Test fun decodeSupabaseRow() {
        val row = """{"id":"id","title":"朝食","user_id":"user","task_date":"2026-04-02",
            "created_at":"2026-04-01T15:00:00+00:00","description":null,"estimated_minute":null}"""
        assertEquals(task, Json { ignoreUnknownKeys = true }.decodeFromString<Task>(row))
    }

    @Test fun timerStopsAndCanBeReset() {
        val running = task.transition(TimerAction.START, now)
        assertEquals(61L, running.elapsed(now + 61.seconds))
        assertEquals(0L, running.elapsed(now - 1.seconds))
        val finished = running.transition(TimerAction.FINISH, now + 80.seconds)
        assertTrue(finished.done)
        assertFalse(finished.running)
        assertEquals(80L, finished.elapsed(now + 120.seconds))
        assertEquals(task, finished.transition(TimerAction.RESET, now))
        assertEquals(setOf("start_time", "end_time"), timerFields(finished, TimerAction.RESET, now).keys)
    }

    @Test fun completionWithoutTimerDoesNotInventDuration() {
        val done = task.transition(TimerAction.FINISH, now)
        assertTrue(done.done)
        assertEquals(0L, done.elapsed(now + 60.seconds))
    }

    @Test(expected = IllegalArgumentException::class)
    fun cannotStartTwice() {
        task.transition(TimerAction.START, now).transition(TimerAction.START, now + 1.seconds)
    }
}
