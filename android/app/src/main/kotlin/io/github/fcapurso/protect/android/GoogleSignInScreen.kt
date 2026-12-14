package io.github.fcapurso.protect.android

import android.annotation.SuppressLint
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import io.github.fcapurso.protect.core.GoogleAccount
import kotlinx.coroutines.delay

private const val GOOGLE_ORIGIN = "https://accounts.google.com"

/** The one-time token in a cookie string, or null while there is none. */
fun oauthTokenFrom(cookieHeader: String?): String? {
    if (cookieHeader.isNullOrEmpty()) return null
    for (part in cookieHeader.split(";")) {
        val pair = part.trim()
        val eq = pair.indexOf('=')
        if (eq <= 0) continue
        if (pair.substring(0, eq) == GoogleAccount.OAUTH_TOKEN_COOKIE) {
            val value = pair.substring(eq + 1)
            if (value.isNotEmpty()) return value
        }
    }
    return null
}

private fun clearWebData() {
    CookieManager.getInstance().removeAllCookies(null)
    CookieManager.getInstance().flush()
    WebStorage.getInstance().deleteAllData()
}

/**
 * Google's own sign-in page in a WebView, as the spike found it works: JavaScript and DOM
 * storage on, the default user agent. The page leaves a one-time oauth_token cookie. The
 * WebView keeps nothing: cookies and storage are cleared before the page loads and again
 * once the token is taken or the screen closes.
 */
@OptIn(ExperimentalMaterial3Api::class)
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun GoogleSignInScreen(email: String, onClose: () -> Unit, onToken: (String) -> Unit) {
    val currentOnToken by rememberUpdatedState(onToken)
    val delivered = remember { mutableStateOf(false) }
    val webView = remember { mutableStateOf<WebView?>(null) }

    fun check() {
        if (delivered.value) return
        val token = oauthTokenFrom(CookieManager.getInstance().getCookie(GOOGLE_ORIGIN)) ?: return
        delivered.value = true
        clearWebData()
        currentOnToken(token)
    }

    BackHandler(onBack = onClose)
    LaunchedEffect(Unit) {
        while (true) {
            delay(1000)
            check()
        }
    }
    DisposableEffect(Unit) {
        clearWebData()
        onDispose {
            webView.value?.destroy()
            clearWebData()
        }
    }

    Column(Modifier.fillMaxSize()) {
        TopAppBar(
            title = { Text("Sign in to $email") },
            actions = { TextButton(onClick = onClose) { Text("Close") } },
        )
        AndroidView(
            modifier = Modifier.fillMaxSize(),
            factory = { context ->
                WebView(context).also { view ->
                    view.layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                    view.settings.javaScriptEnabled = true
                    view.settings.domStorageEnabled = true
                    CookieManager.getInstance().setAcceptCookie(true)
                    view.webViewClient = object : WebViewClient() {
                        override fun onPageFinished(view: WebView?, url: String?) = check()
                    }
                    webView.value = view
                    view.loadUrl(GoogleAccount.EMBEDDED_SETUP_URL)
                }
            },
        )
    }
}
