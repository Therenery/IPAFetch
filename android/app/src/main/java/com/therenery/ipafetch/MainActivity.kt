package com.therenery.ipafetch

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.ScriptHandler
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.io.File
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

class MainActivity : AppCompatActivity() {

    companion object {
        private const val TAG = "IPAFetchMain"
        private const val WEB_MESSAGE_OBJECT_NAME = "IPAFetchAndroidMsg"
        private val ALLOWED_EXTERNAL_SCHEMES = setOf(
            "ipafetch",
            "idroid",
            "altstore",
            "sidestore",
            "tg",
            "apple-magnifier"
        )
    }

    private lateinit var webView: WebView
    private lateinit var downloadManager: IpaDownloadManager
    private lateinit var localIpaHandoff: LocalIpaHandoff
    private lateinit var jsBridge: WebAppJsBridge

    private var documentStartScriptHandler: ScriptHandler? = null
    private var webMessageListenerBound = false
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private val activityDestroyed = AtomicBoolean(false)
    @Volatile private var safeTopPx = 0
    @Volatile private var safeBottomPx = 0
    @Volatile private var safeLeftPx = 0
    @Volatile private var safeRightPx = 0
    @Volatile private var pendingDeepLink: String? = null
    @Volatile private var currentPageUrl: String? = null
    private var webPageReady = false
    private var lastClipboardCandidate: String? = null
    private var lastBackPressAt = 0L

    private val localIpaPickerLauncher = registerForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri != null) {
            localIpaHandoff.inspectAndHandoffLocalUri(uri)
        }
    }

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = filePathCallback ?: return@registerForActivityResult
        filePathCallback = null
        callback.onReceiveValue(extractChooserUris(result.resultCode, result.data))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        downloadManager = IpaDownloadManager(
            context = this,
            getVersionName = ::readAppVersionName,
            isDestroyed = { activityDestroyed.get() },
            emitDownloadEvent = ::emitDownloadEvent,
            emitNativeFetchCallback = ::emitNativeFetchCallback,
            onPackageDownloaded = { file, url, safeName ->
                localIpaHandoff.handleInspectedPackage(file, url, safeName)
            },
            showToast = ::showToast
        )

        localIpaHandoff = LocalIpaHandoff(
            activity = this,
            downloadManager = downloadManager,
            getTargetPackageName = ::getTargetPackageName,
            emitDownloadEvent = ::emitDownloadEvent,
            emitLocalInstallCallback = ::emitLocalInstallCallback,
            onDeepLink = { link -> pendingDeepLink = link },
            showToast = ::showToast
        )

        jsBridge = WebAppJsBridge(
            activity = this,
            downloadManager = downloadManager,
            readClipboardTextInternal = ::readClipboardTextInternal,
            readAppVersionName = ::readAppVersionName,
            getCurrentPageUrl = { currentPageUrl },
            getAllowedServerUrl = ::getServerUrl,
            emitNativeFetchCallback = ::emitNativeFetchCallback,
            onOpenSettings = ::showSettingsDialog,
            onPickLocalIpa = {
                try {
                    localIpaPickerLauncher.launch(arrayOf("*/*"))
                } catch (_: ActivityNotFoundException) {
                    showToast("未找到可用的文件选择器")
                }
            },
            showToast = ::showToast
        )

        val surfaceColor = Color.parseColor("#09090B")
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = surfaceColor
        window.navigationBarColor = surfaceColor
        window.decorView.setBackgroundColor(surfaceColor)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.isNavigationBarContrastEnforced = false
        }
        val insetsController = WindowInsetsControllerCompat(window, window.decorView)
        insetsController.isAppearanceLightStatusBars = false
        insetsController.isAppearanceLightNavigationBars = false

        val rootContainer = FrameLayout(this)
        rootContainer.setBackgroundColor(surfaceColor)
        ViewCompat.setOnApplyWindowInsetsListener(rootContainer) { _, windowInsets ->
            val bars = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            )
            val ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime())
            val density = resources.displayMetrics.density.coerceAtLeast(1f)
            safeTopPx = (bars.top / density).toInt()
            safeBottomPx = (maxOf(bars.bottom, ime.bottom) / density).toInt()
            safeLeftPx = (bars.left / density).toInt()
            safeRightPx = (bars.right / density).toInt()
            injectSafeAreaInsets()
            WindowInsetsCompat.CONSUMED
        }

        webView = WebView(this)
        webView.setBackgroundColor(surfaceColor)
        configureWebView(webView)
        rootContainer.addView(
            webView,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        )
        setContentView(rootContainer)
        ViewCompat.requestApplyInsets(rootContainer)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (!::webView.isInitialized) {
                    finish()
                    return
                }
                val script =
                    "(function(){ try { return typeof window.__IPAFETCH_HANDLE_BACK__ === 'function' ? Boolean(window.__IPAFETCH_HANDLE_BACK__()) : false; } catch(e) { return false; } })()"
                webView.evaluateJavascript(script) { raw ->
                    if (raw?.trim()?.equals("true", ignoreCase = true) == true) {
                        return@evaluateJavascript
                    }
                    if (webView.canGoBack()) {
                        val currentUrl = webView.url.orEmpty()
                        val configuredUrl = getServerUrl()
                        if (currentUrl.isNotEmpty() && !currentUrl.startsWith(configuredUrl.substringBefore("?"))) {
                            webView.goBack()
                            return@evaluateJavascript
                        }
                    }
                    val now = System.currentTimeMillis()
                    if (now - lastBackPressAt <= 2_000L) {
                        finish()
                    } else {
                        lastBackPressAt = now
                        showToast("再按一次退出 IPAFetch")
                    }
                }
            }
        })

        localIpaHandoff.captureIncomingIntent(intent)
        val initialUrl = getServerUrl()
        currentPageUrl = initialUrl
        webView.loadUrl(initialUrl)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        localIpaHandoff.captureIncomingIntent(intent)
        dispatchPendingDeepLink()
        localIpaHandoff.processPendingLocalIpa()
    }

    override fun onResume() {
        super.onResume()
        dispatchPendingDeepLink()
        localIpaHandoff.processPendingLocalIpa()
        if (webPageReady) {
            window.decorView.postDelayed({ checkClipboardForSourceCandidate() }, 250L)
        }
    }

    override fun onDestroy() {
        activityDestroyed.set(true)
        filePathCallback?.onReceiveValue(null)
        filePathCallback = null
        if (::downloadManager.isInitialized) {
            downloadManager.shutdown()
        }
        if (::webView.isInitialized) {
            unbindWebMessageBridge(webView)
            (webView.parent as? ViewGroup)?.removeView(webView)
            webView.stopLoading()
            webView.destroy()
        }
        super.onDestroy()
    }

    private fun unbindWebMessageBridge(target: WebView) {
        documentStartScriptHandler?.remove()
        documentStartScriptHandler = null
        if (webMessageListenerBound && WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.removeWebMessageListener(target, WEB_MESSAGE_OBJECT_NAME)
            webMessageListenerBound = false
        }
    }

    private fun bindWebMessageBridge(target: WebView, serverUrl: String) {
        unbindWebMessageBridge(target)
        val originRule = WebOriginGuard.toOriginRule(serverUrl) ?: return
        val allowedRules = setOf(originRule)

        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(
                target,
                WEB_MESSAGE_OBJECT_NAME,
                allowedRules
            ) { _, message, sourceOrigin, isMainFrame, replyProxy ->
                val allowedUrl = getServerUrl()
                if (!isMainFrame || !WebOriginGuard.isSameOrigin(sourceOrigin.toString(), allowedUrl)) {
                    Log.w(TAG, "Blocked untrusted web message from origin=$sourceOrigin isMainFrame=$isMainFrame")
                    return@addWebMessageListener
                }
                jsBridge.handleWebMessage(message.data, replyProxy)
            }
            webMessageListenerBound = true
        } else {
            Log.w(TAG, "WebView does not support WEB_MESSAGE_LISTENER")
        }

        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            documentStartScriptHandler = WebViewCompat.addDocumentStartJavaScript(
                target,
                jsBridge.buildRuntimeInfoScript(),
                allowedRules
            )
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView(target: WebView) {
        val settings = target.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        @Suppress("DEPRECATION")
        settings.databaseEnabled = true
        settings.allowFileAccess = false
        settings.allowContentAccess = true
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = true

        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(target, false)
        bindWebMessageBridge(target, getServerUrl())

        target.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                val uri = request?.url ?: return false
                val scheme = uri.scheme?.lowercase(Locale.ROOT).orEmpty()
                val isMainFrame = request.isForMainFrame
                if (scheme == "about" || scheme == "blob") {
                    return false
                }
                if (scheme == "javascript" || scheme == "data") {
                    return true
                }
                if (scheme != "http" && scheme != "https") {
                    if (isMainFrame && scheme in ALLOWED_EXTERNAL_SCHEMES) {
                        jsBridge.openExternalUrl(uri)
                    } else {
                        Log.w(TAG, "Blocked external scheme: $scheme isMainFrame=$isMainFrame")
                    }
                    return true
                }
                val host = uri.host?.lowercase(Locale.ROOT).orEmpty()
                if (host == "t.me" || host == "telegram.me") {
                    if (isMainFrame) {
                        jsBridge.openExternalUrl(uri)
                    }
                    return true
                }
                if (isMainFrame && shouldOpenInExternalBrowser(uri)) {
                    jsBridge.openExternalUrl(uri)
                    return true
                }
                return false
            }

            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                super.onPageStarted(view, url, favicon)
                currentPageUrl = url
            }

            override fun doUpdateVisitedHistory(view: WebView?, url: String?, isReload: Boolean) {
                super.doUpdateVisitedHistory(view, url, isReload)
                if (!url.isNullOrBlank()) {
                    currentPageUrl = url
                }
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                currentPageUrl = url ?: view?.url
                webPageReady = true
                if (WebOriginGuard.isSameOrigin(currentPageUrl, getServerUrl())) {
                    evaluateJs(jsBridge.buildRuntimeInfoScript())
                }
                injectSafeAreaInsets()
                dispatchPendingDeepLink()
            }
        }

        target.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView?,
                callback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                filePathCallback?.onReceiveValue(null)
                filePathCallback = callback
                val intent = try {
                    fileChooserParams?.createIntent() ?: createFallbackFileIntent()
                } catch (_: Exception) {
                    createFallbackFileIntent()
                }
                return try {
                    fileChooserLauncher.launch(intent)
                    true
                } catch (_: ActivityNotFoundException) {
                    filePathCallback?.onReceiveValue(null)
                    filePathCallback = null
                    showToast("未找到可用文件选择器")
                    false
                }
            }
        }

        target.setDownloadListener { url, _, contentDisposition, mimeType, _ ->
            if (url.isNullOrBlank()) return@setDownloadListener
            val lowerUrl = url.lowercase(Locale.ROOT)
            if (!lowerUrl.startsWith("http://") && !lowerUrl.startsWith("https://")) {
                showToast("暂不支持下载该类型链接")
                return@setDownloadListener
            }
            val safeName = downloadManager.sanitizeFileName(URLUtil.guessFileName(url, contentDisposition, mimeType))
            if (isPackageFile(url, safeName)) {
                downloadManager.startNativeDownload(url, safeName)
            } else {
                jsBridge.openExternalUrl(Uri.parse(url))
            }
        }
    }

    private fun createFallbackFileIntent(): Intent = Intent(Intent.ACTION_GET_CONTENT).apply {
        addCategory(Intent.CATEGORY_OPENABLE)
        type = "*/*"
    }

    private fun extractChooserUris(resultCode: Int, data: Intent?): Array<Uri>? {
        if (resultCode != RESULT_OK || data == null) return null
        val parsed = WebChromeClient.FileChooserParams.parseResult(resultCode, data)
        if (!parsed.isNullOrEmpty()) return parsed
        val clipData = data.clipData
        if (clipData != null && clipData.itemCount > 0) {
            return Array(clipData.itemCount) { index -> clipData.getItemAt(index).uri }
        }
        return data.data?.let { arrayOf(it) }
    }

    private fun shouldOpenInExternalBrowser(uri: Uri): Boolean {
        if (WebOriginGuard.isSameOrigin(uri.toString(), getServerUrl())) return false
        if (isGithubStaticPackageUrl(uri)) return false
        return true
    }

    private fun isGithubStaticPackageUrl(uri: Uri): Boolean {
        val host = uri.host?.lowercase(Locale.ROOT) ?: return false
        val isGithubHost = host == "github.com" || host.endsWith(".github.com") || host.endsWith(".githubusercontent.com")
        if (!isGithubHost) return false
        val path = uri.path?.lowercase(Locale.ROOT).orEmpty()
        return path.endsWith(".ipa") || path.endsWith(".tipa") || path.endsWith(".apk")
    }

    private fun isPackageFile(url: String, fileName: String): Boolean {
        val cleanUrl = url.lowercase(Locale.ROOT).substringBefore('?').substringBefore('#')
        val lowerName = fileName.lowercase(Locale.ROOT)
        return lowerName.endsWith(".ipa") || lowerName.endsWith(".tipa") || lowerName.endsWith(".apk") ||
            cleanUrl.endsWith(".ipa") || cleanUrl.endsWith(".tipa") || cleanUrl.endsWith(".apk")
    }

    private fun dispatchPendingDeepLink() {
        val deepLink = pendingDeepLink ?: return
        if (!webPageReady || activityDestroyed.get() || !::webView.isInitialized) return
        if (!WebOriginGuard.isSameOrigin(currentPageUrl, getServerUrl())) {
            Log.w(TAG, "Blocked deep link dispatch on non-same-origin page: $currentPageUrl")
            return
        }
        val jsonLiteral = JSONObject.quote(deepLink)
        val script = """
            (function(){
              var link = $jsonLiteral;
              window.__IPAFETCH_PENDING_DEEPLINK__ = link;
              window.dispatchEvent(new CustomEvent('ipafetch-deeplink', { detail: link }));
            })();
        """.trimIndent()
        runOnUiThread {
            if (!isFinishing && !isDestroyed && ::webView.isInitialized) {
                val activeUrl = webView.url ?: currentPageUrl
                if (!WebOriginGuard.isSameOrigin(activeUrl, getServerUrl())) {
                    Log.w(TAG, "Blocked deep link dispatch on non-same-origin page: $activeUrl")
                    return@runOnUiThread
                }
                pendingDeepLink = null
                webView.evaluateJavascript(script, null)
            }
        }
    }

    private fun readClipboardTextInternal(): String {
        return try {
            val manager = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
            val clip = manager?.primaryClip ?: return ""
            if (clip.itemCount <= 0) return ""
            clip.getItemAt(0)?.coerceToText(this)?.toString()?.trim().orEmpty()
        } catch (_: Exception) {
            ""
        }
    }

    private fun isClipboardSourceCandidate(text: String): Boolean {
        val trimmed = text.trim()
        if (trimmed.isEmpty() || trimmed.length > 50_000) return false
        val lower = trimmed.lowercase(Locale.ROOT)
        if (lower.startsWith("ipafetch://") || lower.startsWith("ipafetch:")) return true
        if (lower.startsWith("source[") && trimmed.endsWith("]")) return true
        if (!trimmed.contains(Regex("\\s")) && (lower.startsWith("http://") || lower.startsWith("https://"))) {
            val clean = lower.substringBefore('?').substringBefore('#')
            if (clean.endsWith(".json") || lower.contains("altstore") || lower.contains("sidestore") ||
                lower.contains("trollapps") || lower.contains("playcover")
            ) return true
        }
        return false
    }

    private fun checkClipboardForSourceCandidate() {
        if (activityDestroyed.get() || isFinishing || isDestroyed || !::webView.isInitialized) return
        val text = readClipboardTextInternal()
        if (!isClipboardSourceCandidate(text) || text == lastClipboardCandidate) return
        lastClipboardCandidate = text
        val jsonLiteral = JSONObject.quote(text)
        evaluateJs("(function(){ window.dispatchEvent(new CustomEvent('ipafetch-clipboard-candidate', { detail: $jsonLiteral })); })();")
    }

    private fun injectSafeAreaInsets() {
        evaluateJs(
            "(function(){ var s = document.documentElement && document.documentElement.style; if (!s) return; " +
                "s.setProperty('--safe-top', '${safeTopPx}px'); s.setProperty('--safe-bottom', '${safeBottomPx}px'); " +
                "s.setProperty('--safe-left', '${safeLeftPx}px'); s.setProperty('--safe-right', '${safeRightPx}px'); })();"
        )
    }

    private fun emitLocalInstallCallback(file: File, report: IpaDrmReport) {
        val safeJson = localIpaHandoff.buildLocalInstallPayload(file, report)
        evaluateJs("window.__ipafetchLocalInstallCallback && window.__ipafetchLocalInstallCallback($safeJson)")
    }

    private fun emitNativeFetchCallback(requestId: String, ok: Boolean, textOrError: String) {
        val idJson = JSONObject.quote(requestId)
        val payloadJson = JSONObject.quote(textOrError)
        evaluateJs("window.__IPAFETCH_NATIVE_FETCH_CB__ && window.__IPAFETCH_NATIVE_FETCH_CB__($idJson, $ok, $payloadJson);")
    }

    private fun emitDownloadEvent(
        status: String,
        progress: Int?,
        message: String?,
        url: String,
        filename: String,
        channel: String,
        savedPath: String?
    ) {
        val payload = JSONObject().apply {
            put("status", status)
            if (progress != null) put("progress", progress)
            if (!message.isNullOrBlank()) put("message", message)
            put("url", url)
            put("filename", filename)
            put("channel", channel)
            if (!savedPath.isNullOrBlank()) put("savedPath", savedPath)
        }
        val safeJson = payload.toString().replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")
        evaluateJs("window.__ipafetchNativeDownloadCallback && window.__ipafetchNativeDownloadCallback($safeJson)")
    }

    private fun evaluateJs(script: String) {
        if (activityDestroyed.get()) return
        runOnUiThread {
            if (!isFinishing && !isDestroyed && ::webView.isInitialized) {
                webView.evaluateJavascript(script, null)
            }
        }
    }

    private fun showSettingsDialog() {
        MainSettingsStore.showDialog(
            this,
            { url ->
                bindWebMessageBridge(webView, url)
                currentPageUrl = url
                webView.loadUrl(url)
            },
            ::showToast
        )
    }

    private fun getServerUrl(): String = MainSettingsStore.getServerUrl(this)
    private fun getTargetPackageName(): String = MainSettingsStore.getTargetPackageName(this)

    private fun readAppVersionName(): String = try {
        val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            packageManager.getPackageInfo(packageName, PackageManager.PackageInfoFlags.of(0L))
        } else {
            @Suppress("DEPRECATION")
            packageManager.getPackageInfo(packageName, 0)
        }
        info.versionName?.takeIf { it.isNotBlank() } ?: "0.0.0"
    } catch (_: Exception) {
        "0.0.0"
    }

    private fun showToast(text: String) {
        runOnUiThread {
            if (!isFinishing && !isDestroyed) Toast.makeText(this, text, Toast.LENGTH_SHORT).show()
        }
    }
}
