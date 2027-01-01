package com.tryjunie.tasks.ui

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.compose.*
import com.tryjunie.tasks.BuildConfig
import com.tryjunie.tasks.di.AppModule
import com.tryjunie.tasks.ui.screens.LoginScreen
import com.tryjunie.tasks.ui.screens.TaskListScreen
import com.tryjunie.tasks.ui.viewmodels.AuthViewModel
import io.github.jan.supabase.gotrue.SessionStatus

@Composable
fun TaskManagementApp() {
    if (AppModule.localMode) {
        TaskListScreen(null)
        return
    }
    if (!BuildConfig.SUPABASE_URL.startsWith("https://") || BuildConfig.SUPABASE_ANON_KEY.isBlank()) {
        Box(Modifier.fillMaxSize().padding(32.dp), contentAlignment = Alignment.Center) {
            Text("接続設定が必要です。android/local.properties に SUPABASE_URL（HTTPS）と SUPABASE_ANON_KEY を設定して再ビルドしてください。")
        }
        return
    }
    val auth: AuthViewModel = hiltViewModel()
    val session by auth.session.collectAsStateWithLifecycle()
    when (session) {
        SessionStatus.LoadingFromStorage -> Box(Modifier.fillMaxSize(), Alignment.Center) {
            CircularProgressIndicator()
        }
        is SessionStatus.Authenticated -> {
            // Scope tasks to the signed-in navigation entry, including after rotation.
            val nav = rememberNavController()
            NavHost(nav, startDestination = "tasks") {
                composable("tasks") { TaskListScreen(auth) }
            }
        }
        else -> LoginScreen(auth, session == SessionStatus.NetworkError)
    }
}
