package com.tryjunie.tasks.ui.viewmodels

import androidx.compose.runtime.*
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.tryjunie.tasks.data.AuthRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltViewModel
class AuthViewModel @Inject constructor(private val repository: AuthRepository) : ViewModel() {
    val session = repository.session
    var busy by mutableStateOf(false)
        private set
    var message by mutableStateOf<String?>(null)
        private set

    fun clearMessage() { message = null }

    fun submit(email: String, password: String, register: Boolean) {
        runRequest(if (register) "登録できませんでした。入力内容と接続を確認してください。" else
            "ログインできませんでした。メールアドレス、パスワードと接続を確認してください。") {
            if (register) {
                repository.register(email, password)
                message = "確認メールが届いた場合は、リンクを開いてからログインしてください。"
            } else repository.login(email, password)
        }
    }

    fun logout() = runRequest("ログアウトできませんでした。接続を確認してください。") {
        repository.logout()
    }

    private fun runRequest(failure: String, block: suspend () -> Unit) {
        if (busy) return
        busy = true
        clearMessage()
        viewModelScope.launch {
            try {
                block()
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                message = failure
            } finally {
                busy = false
            }
        }
    }
}
