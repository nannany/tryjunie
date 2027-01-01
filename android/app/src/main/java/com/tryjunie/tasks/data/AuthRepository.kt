package com.tryjunie.tasks.data

import io.github.jan.supabase.gotrue.Auth
import io.github.jan.supabase.gotrue.providers.builtin.Email
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class AuthRepository @Inject constructor(private val auth: Auth) {
    val session = auth.sessionStatus

    suspend fun login(address: String, secret: String) {
        auth.signInWith(Email) {
            email = address.trim()
            password = secret
        }
    }

    suspend fun register(address: String, secret: String) {
        auth.signUpWith(Email) {
            email = address.trim()
            password = secret
        }
    }

    suspend fun logout() = auth.signOut()
}
