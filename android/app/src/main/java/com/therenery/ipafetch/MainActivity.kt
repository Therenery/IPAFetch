package com.therenery.ipafetch

import android.annotation.SuppressLint
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.text.InputType
import android.util.TypedValue
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

class MainActivity : AppCompatActivity() {

    companion object {
        private const val PREFS_NAME = "ipafetch_prefs"
        private const val KEY_SERVER_URL = "server_url"
        private const val KEY_TARGET_PACKAGE = "target_package"
        private const val DEFAULT_SERVER_URL = "https://therenery.github.io/IPAFetch/"
        private const val JS_BRIDGE_NAME = "IPAFetchAndroid"
        private const val DOWNLOAD_CACHE_DIR = "ipa_downloads"
        private const val MAX_CACHE_AGE_MS = 24L * 60L * 60L * 1000L
        private const val MAX_CACHED_FILES = 3
        private const val PROGRESS_INTERVAL_MS = 300L
        private const val PROGRESS_STEP_PERCENT = 2
        private const val MAX_REDIRECTS = 5
        private const val BUFFER_SIZE = 16 * 1024
        private const val FIREFOX_PACKAGE = "org.mozilla.firefox"
    }

    private lateinit var webView: WebView
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private val downloadExecutor = Executors.newSingleThreadExecutor()
    private val fetchExecutor = Executors.newCachedThreadPool()
    private val isDownloading = AtomicBoolean(false)
    private val activityDestroyed = AtomicBoolean(false)
    @Volatile private var safeTopPx = 0
    @Volatile private var safeBottomPx = 0
    @Volatile private var safeLeftPx = 0
    @Volatile private var safeRightPx = 0
    @Volatile private var pendingDeepLink: String? = null
    @Volatile private var pendingLocalIpaUri: Uri? = null
    private var webPageReady = false
    private var lastClipboardCandidate: String? = null
    private var lastBackPressAt = 0L

    private val localIpaPickerLauncher = registerForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri != null) {
            inspectAndHandoffLocalUri(uri)
        }
    }

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = filePathCallback ?: return@registerForActivityResult
        filePathCallback = null

        val uris = extractChooserUris(result.resultCode, result.data)
        callback.onReceiveValue(uris)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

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
                    val handled = raw?.trim()?.equals("true", ignoreCase = true) == true
                    if (handled) {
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

        captureIncomingIntent(intent)
        webView.loadUrl(getServerUrl())
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        captureIncomingIntent(intent)
        dispatchPendingDeepLink()
        processPendingLocalIpa()
    }

    override fun onResume() {
        super.onResume()
        dispatchPendingDeepLink()
        processPendingLocalIpa()
        if (webPageReady) {
            window.decorView.postDelayed({ checkClipboardForSourceCandidate() }, 250L)
        }
    }

    override fun onDestroy() {
        activityDestroyed.set(true)
        filePathCallback?.onReceiveValue(null)
        filePathCallback = null
        downloadExecutor.shutdownNow()
        fetchExecutor.shutdownNow()
        if (::webView.isInitialized) {
            webView.removeJavascriptInterface(JS_BRIDGE_NAME)
            (webView.parent as? ViewGroup)?.removeView(webView)
            webView.stopLoading()
            webView.destroy()
        }
        super.onDestroy()
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView(target: WebView) {
        val settings = target.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        @Suppress("DEPRECATION")
        settings.databaseEnabled = true
        settings.allowFileAccess = true
        settings.allowContentAccess = true
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = true

        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(target, true)

        target.addJavascriptInterface(AndroidBridge(), JS_BRIDGE_NAME)

        target.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                val uri = request?.url ?: return false
                val scheme = uri.scheme?.lowercase(Locale.ROOT).orEmpty()

                if (scheme == "about" || scheme == "blob" || scheme == "data" || scheme == "javascript") {
                    return false
                }

                if (scheme != "http" && scheme != "https") {
                    openExternalUrl(uri)
                    return true
                }

                val host = uri.host?.lowercase(Locale.ROOT).orEmpty()
                if (host == "t.me" || host == "telegram.me") {
                    openExternalUrl(uri)
                    return true
                }

                if (request.isForMainFrame && !request.isRedirect && shouldOpenInExternalBrowser(uri)) {
                    openExternalUrl(uri)
                    return true
                }

                return false
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                webPageReady = true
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

            val guessed = URLUtil.guessFileName(url, contentDisposition, mimeType)
            val safeName = sanitizeFileName(guessed)
            if (isPackageFile(url, safeName)) {
                startNativeDownload(url, safeName)
            } else {
                openExternalUrl(Uri.parse(url))
            }
        }
    }

    private fun createFallbackFileIntent(): Intent {
        return Intent(Intent.ACTION_GET_CONTENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
        }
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
        val targetHost = uri.host?.lowercase(Locale.ROOT) ?: return false
        val configuredHost = Uri.parse(getServerUrl()).host?.lowercase(Locale.ROOT)
        if (configuredHost != null && targetHost == configuredHost) {
            return false
        }
        if (isGithubStaticPackageUrl(uri)) {
            return false
        }
        return true
    }

    private fun isGithubStaticPackageUrl(uri: Uri): Boolean {
        val host = uri.host?.lowercase(Locale.ROOT) ?: return false
        val isGithubHost = host == "github.com" ||
            host.endsWith(".github.com") ||
            host.endsWith(".githubusercontent.com")
        if (!isGithubHost) return false

        val path = uri.path?.lowercase(Locale.ROOT).orEmpty()
        return path.endsWith(".ipa") || path.endsWith(".tipa") || path.endsWith(".apk")
    }

    private fun isPackageFile(url: String, fileName: String): Boolean {
        val cleanUrl = url.lowercase(Locale.ROOT).substringBefore('?').substringBefore('#')
        val lowerName = fileName.lowercase(Locale.ROOT)
        return lowerName.endsWith(".ipa") ||
            lowerName.endsWith(".tipa") ||
            lowerName.endsWith(".apk") ||
            cleanUrl.endsWith(".ipa") ||
            cleanUrl.endsWith(".tipa") ||
            cleanUrl.endsWith(".apk")
    }

    private fun captureIncomingIntent(intent: Intent?) {
        if (intent == null) return
        val action = intent.action
        val data = intent.data
        if (data != null && data.scheme?.equals("ipafetch", ignoreCase = true) == true) {
            pendingDeepLink = data.toString()
            return
        }

        if (action == Intent.ACTION_VIEW && data != null) {
            val scheme = data.scheme?.lowercase(Locale.ROOT).orEmpty()
            if (scheme == "content" || scheme == "file") {
                pendingLocalIpaUri = data
            }
            return
        }

        if (action == Intent.ACTION_SEND) {
            val streamUri = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
            } else {
                @Suppress("DEPRECATION")
                intent.getParcelableExtra(Intent.EXTRA_STREAM)
            }
            if (streamUri != null) {
                pendingLocalIpaUri = streamUri
            }
        }
    }

    private fun processPendingLocalIpa() {
        val uri = pendingLocalIpaUri ?: return
        pendingLocalIpaUri = null
        inspectAndHandoffLocalUri(uri)
    }

    private fun resolveDisplayName(uri: Uri): String {
        try {
            contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (idx >= 0) {
                        val name = cursor.getString(idx)?.trim()
                        if (!name.isNullOrEmpty()) return sanitizeFileName(name)
                    }
                }
            }
        } catch (_: Exception) {
            // 忽略元数据查询异常，回退 URI 路径名
        }
        val segment = uri.lastPathSegment?.substringAfterLast('/')?.trim().orEmpty()
        return sanitizeFileName(if (segment.isNotEmpty()) segment else "local_app.ipa")
    }

    private fun inspectAndHandoffLocalUri(uri: Uri) {
        if (!isDownloading.compareAndSet(false, true)) {
            showToast("当前已有任务进行中，请稍候")
            return
        }

        val displayName = resolveDisplayName(uri)
        val sourceUrl = uri.toString()
        downloadExecutor.execute {
            var tempFile: File? = null
            try {
                val downloadDir = File(cacheDir, DOWNLOAD_CACHE_DIR)
                if (!downloadDir.exists()) {
                    downloadDir.mkdirs()
                }
                cleanOldDownloads(downloadDir)

                val targetFile = File(downloadDir, displayName)
                val partFile = File(downloadDir, "$displayName.part")
                if (partFile.exists()) partFile.delete()
                tempFile = partFile

                emitDownloadEvent("progress", 0, "正在读取本地安装包", sourceUrl, displayName)
                val inputStream = contentResolver.openInputStream(uri)
                    ?: throw IllegalStateException("无法读取所选本地文件")
                BufferedInputStream(inputStream, BUFFER_SIZE).use { input ->
                    FileOutputStream(partFile).use { output ->
                        val buffer = ByteArray(BUFFER_SIZE)
                        while (true) {
                            if (activityDestroyed.get() || Thread.currentThread().isInterrupted) {
                                throw InterruptedException("导入已取消")
                            }
                            val read = input.read(buffer)
                            if (read == -1) break
                            output.write(buffer, 0, read)
                        }
                        output.flush()
                    }
                }

                if (targetFile.exists()) targetFile.delete()
                if (!partFile.renameTo(targetFile)) {
                    partFile.copyTo(targetFile, overwrite = true)
                    partFile.delete()
                }
                tempFile = null

                handleInspectedPackage(targetFile, sourceUrl, displayName)
            } catch (e: Exception) {
                tempFile?.delete()
                if (!activityDestroyed.get()) {
                    val reason = e.message?.takeIf { it.isNotBlank() } ?: "本地导入失败"
                    emitDownloadEvent("error", null, reason, sourceUrl, displayName)
                    showToast("导入失败：$reason")
                }
            } finally {
                isDownloading.set(false)
            }
        }
    }

    private fun handleInspectedPackage(targetFile: File, url: String, safeName: String) {
        val isApkFile = targetFile.name.lowercase(Locale.ROOT).endsWith(".apk")
        if (isApkFile) {
            emitDownloadEvent("done", 100, "下载完成，正在拉起系统安装器", url, safeName)
            runOnUiThread {
                if (!isFinishing && !isDestroyed) {
                    openDownloadedFile(targetFile, null)
                }
            }
            return
        }

        val report = IpaDrmInspector.inspect(targetFile)
        when (report.status) {
            IpaDrmStatus.DECRYPTED -> {
                emitDownloadEvent("done", 100, "已通过明文校验，正在移交 iDroid", url, safeName)
                runOnUiThread {
                    if (!isFinishing && !isDestroyed) {
                        showToast("已通过明文校验，正在移交 iDroid")
                        openDownloadedFile(targetFile, report)
                    }
                }
            }
            IpaDrmStatus.UNKNOWN -> {
                emitDownloadEvent("done", 100, "下载完成，正在打开安装工具", url, safeName)
                runOnUiThread {
                    if (!isFinishing && !isDestroyed) {
                        openDownloadedFile(targetFile, report)
                    }
                }
            }
            IpaDrmStatus.ENCRYPTED -> {
                emitDownloadEvent("done", 100, "检测到 FairPlay 加密包，等待确认", url, safeName)
                runOnUiThread {
                    if (!isFinishing && !isDestroyed) {
                        showDrmWarningDialog(
                            title = "检测到 FairPlay 加密包",
                            message = "该安装包仍带有苹果官方 DRM 加密（cryptid 非 0），在 iDroid 或常规侧载环境中无法直接运行，建议更换已脱壳版本。",
                            targetFile = targetFile,
                            report = report
                        )
                    }
                }
            }
            IpaDrmStatus.UNSUPPORTED_32BIT -> {
                emitDownloadEvent("done", 100, "检测到 32 位应用，等待确认", url, safeName)
                runOnUiThread {
                    if (!isFinishing && !isDestroyed) {
                        showDrmWarningDialog(
                            title = "检测到远古 32 位应用",
                            message = "该安装包不包含 64 位 ARM64 架构，无法在现代 iOS / iDroid 环境中运行。",
                            targetFile = targetFile,
                            report = report
                        )
                    }
                }
            }
        }
    }

    private fun isFirefoxInstalled(): Boolean {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                packageManager.getPackageInfo(
                    FIREFOX_PACKAGE,
                    PackageManager.PackageInfoFlags.of(0L)
                )
            } else {
                @Suppress("DEPRECATION")
                packageManager.getPackageInfo(FIREFOX_PACKAGE, 0)
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun openExternalUrlWithPreference(rawUrl: String, preferFirefox: Boolean) {
        val trimmed = rawUrl.trim()
        val lower = trimmed.lowercase(Locale.ROOT)
        if (!lower.startsWith("http://") && !lower.startsWith("https://")) {
            showToast("仅支持打开 http 或 https 链接")
            return
        }
        val uri = try {
            Uri.parse(trimmed)
        } catch (_: Exception) {
            showToast("链接格式无效")
            return
        }

        if (preferFirefox && isFirefoxInstalled()) {
            val ffIntent = Intent(Intent.ACTION_VIEW, uri).apply {
                setPackage(FIREFOX_PACKAGE)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            try {
                startActivity(ffIntent)
                return
            } catch (_: Exception) {
                // 异常时回退系统默认浏览器
            }
        }
        openExternalUrl(uri)
    }

    private fun emitLocalInstallCallback(file: File, report: IpaDrmReport) {
        if (activityDestroyed.get()) return
        val payload = JSONObject().apply {
            if (!report.bundleId.isNullOrBlank()) put("bundleId", report.bundleId)
            if (!report.version.isNullOrBlank()) put("version", report.version)
            if (!report.appName.isNullOrBlank()) put("name", report.appName)
            put("drmStatus", report.status.name)
            put("filename", file.name)
        }
        val safeJson = payload.toString()
            .replace("\u2028", "\\u2028")
            .replace("\u2029", "\\u2029")
        runOnUiThread {
            if (!isFinishing && !isDestroyed && ::webView.isInitialized) {
                val script =
                    "window.__ipafetchLocalInstallCallback && window.__ipafetchLocalInstallCallback($safeJson)"
                webView.evaluateJavascript(script, null)
            }
        }
    }

    private fun dispatchPendingDeepLink() {
        val deepLink = pendingDeepLink ?: return
        if (!webPageReady || activityDestroyed.get() || !::webView.isInitialized) return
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
        if (lower.startsWith("ipafetch://")) return true
        if (lower.startsWith("ipafetch:")) return true
        if (lower.startsWith("source[") && trimmed.endsWith("]")) return true
        if (!trimmed.contains(Regex("\\s")) && (lower.startsWith("http://") || lower.startsWith("https://"))) {
            val clean = lower.substringBefore('?').substringBefore('#')
            if (clean.endsWith(".json") ||
                lower.contains("altstore") ||
                lower.contains("sidestore") ||
                lower.contains("trollapps") ||
                lower.contains("playcover")
            ) {
                return true
            }
        }
        return false
    }

    private fun checkClipboardForSourceCandidate() {
        if (activityDestroyed.get() || isFinishing || isDestroyed || !::webView.isInitialized) return
        val text = readClipboardTextInternal()
        if (!isClipboardSourceCandidate(text)) return
        if (text == lastClipboardCandidate) return
        lastClipboardCandidate = text
        val jsonLiteral = JSONObject.quote(text)
        val script = """
            (function(){
              window.dispatchEvent(new CustomEvent('ipafetch-clipboard-candidate', { detail: $jsonLiteral }));
            })();
        """.trimIndent()
        runOnUiThread {
            if (!isFinishing && !isDestroyed && ::webView.isInitialized) {
                webView.evaluateJavascript(script, null)
            }
        }
    }

    private fun startPublicDownload(url: String, rawFilename: String) {
        val safeName = sanitizeFileName(rawFilename)
        val lowerUrl = url.lowercase(Locale.ROOT)
        if (!lowerUrl.startsWith("http://") && !lowerUrl.startsWith("https://")) {
            emitDownloadEvent("error", null, "下载地址协议不受支持", url, safeName, "public", null)
            return
        }

        if (!isDownloading.compareAndSet(false, true)) {
            showToast("当前已有下载任务进行中")
            return
        }

        downloadExecutor.execute {
            var connection: HttpURLConnection? = null
            var mediaStoreUri: Uri? = null
            try {
                emitDownloadEvent("progress", 0, "正在连接下载地址", url, safeName, "public", null)
                connection = openConnectionWithRedirects(url)

                val code = connection.responseCode
                if (code !in 200..299) {
                    throw IllegalStateException("服务器返回状态码 $code")
                }

                val totalBytes = connection.contentLengthLong
                val relativeDisplayPath = "Downloads/IPAFetch/$safeName"
                var savedDisplayPath = relativeDisplayPath
                var downloadedBytes = 0L
                var lastReportTime = 0L
                var lastReportPercent = -1

                val outputStream = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    val values = ContentValues().apply {
                        put(MediaStore.Downloads.DISPLAY_NAME, safeName)
                        put(MediaStore.Downloads.MIME_TYPE, "application/octet-stream")
                        put(MediaStore.Downloads.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/IPAFetch")
                        put(MediaStore.Downloads.IS_PENDING, 1)
                    }
                    val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                        ?: throw IllegalStateException("无法创建下载目录文件")
                    mediaStoreUri = uri
                    contentResolver.openOutputStream(uri)
                        ?: throw IllegalStateException("无法写入下载目录文件")
                } else {
                    val publicBase = try {
                        @Suppress("DEPRECATION")
                        File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "IPAFetch")
                    } catch (_: Exception) {
                        File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "IPAFetch")
                    }
                    val targetDir = if (publicBase.exists() || publicBase.mkdirs()) {
                        publicBase
                    } else {
                        val fallback = File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "IPAFetch")
                        fallback.mkdirs()
                        savedDisplayPath = fallback.absolutePath + "/$safeName"
                        fallback
                    }
                    val targetFile = File(targetDir, safeName)
                    FileOutputStream(targetFile)
                }

                BufferedInputStream(connection.inputStream, BUFFER_SIZE).use { input ->
                    outputStream.use { output ->
                        val buffer = ByteArray(BUFFER_SIZE)
                        while (true) {
                            if (activityDestroyed.get() || Thread.currentThread().isInterrupted) {
                                throw InterruptedException("下载已取消")
                            }
                            val read = input.read(buffer)
                            if (read == -1) break
                            output.write(buffer, 0, read)
                            downloadedBytes += read

                            val now = System.currentTimeMillis()
                            val percent = if (totalBytes > 0L) {
                                ((downloadedBytes * 100L) / totalBytes).toInt().coerceIn(0, 100)
                            } else {
                                null
                            }
                            val timeDue = now - lastReportTime >= PROGRESS_INTERVAL_MS
                            val stepDue = percent != null && percent - lastReportPercent >= PROGRESS_STEP_PERCENT
                            if (timeDue || stepDue) {
                                val msg = if (percent != null) {
                                    "正在保存 $percent%"
                                } else {
                                    "已保存 ${formatBytes(downloadedBytes)}"
                                }
                                emitDownloadEvent("progress", percent, msg, url, safeName, "public", null)
                                lastReportTime = now
                                if (percent != null) {
                                    lastReportPercent = percent
                                }
                            }
                        }
                        output.flush()
                    }
                }

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && mediaStoreUri != null) {
                    val completeValues = ContentValues().apply {
                        put(MediaStore.Downloads.IS_PENDING, 0)
                    }
                    contentResolver.update(mediaStoreUri, completeValues, null, null)
                }

                emitDownloadEvent(
                    "done",
                    100,
                    "已保存至 $savedDisplayPath",
                    url,
                    safeName,
                    "public",
                    savedDisplayPath
                )
                showToast("已保存至 $savedDisplayPath")
            } catch (e: Exception) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && mediaStoreUri != null) {
                    try {
                        contentResolver.delete(mediaStoreUri, null, null)
                    } catch (_: Exception) {
                    }
                }
                if (!activityDestroyed.get()) {
                    val reason = e.message?.takeIf { it.isNotBlank() } ?: "保存失败"
                    emitDownloadEvent("error", null, reason, url, safeName, "public", null)
                    showToast("保存失败：$reason")
                }
            } finally {
                connection?.disconnect()
                isDownloading.set(false)
            }
        }
    }

    private fun injectSafeAreaInsets() {
        if (activityDestroyed.get()) return
        val script = """
            (function(){
              var s = document.documentElement && document.documentElement.style;
              if (!s) return;
              s.setProperty('--safe-top', '${safeTopPx}px');
              s.setProperty('--safe-bottom', '${safeBottomPx}px');
              s.setProperty('--safe-left', '${safeLeftPx}px');
              s.setProperty('--safe-right', '${safeRightPx}px');
            })();
        """.trimIndent()
        runOnUiThread {
            if (!isFinishing && !isDestroyed && ::webView.isInitialized) {
                webView.evaluateJavascript(script, null)
            }
        }
    }

    private fun openExternalUrl(uri: Uri) {
        val intent = Intent(Intent.ACTION_VIEW, uri).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        try {
            startActivity(intent)
        } catch (_: ActivityNotFoundException) {
            showToast("未找到可打开此链接的应用")
        } catch (_: Exception) {
            showToast("打开外部链接失败")
        }
    }

    private fun showSettingsDialog() {
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            val horizontal = dp(20)
            val vertical = dp(12)
            setPadding(horizontal, vertical, horizontal, 0)
        }

        val urlLabel = TextView(this).apply {
            text = "服务器地址"
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
        }
        val urlInput = EditText(this).apply {
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            isSingleLine = true
            hint = DEFAULT_SERVER_URL
            setText(getServerUrl())
        }

        val pkgLabel = TextView(this).apply {
            text = "可选直达包名"
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            setPadding(0, dp(12), 0, 0)
        }
        val pkgInput = EditText(this).apply {
            inputType = InputType.TYPE_CLASS_TEXT
            isSingleLine = true
            hint = "留空则使用系统打开方式"
            setText(getTargetPackageName())
        }

        val idroidPresetButton = TextView(this).apply {
            text = "填入 iDroid 包名 dev.idroid.panel"
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setTextColor(Color.parseColor("#2563EB"))
            setPadding(0, dp(6), 0, dp(4))
            setOnClickListener {
                pkgInput.setText("dev.idroid.panel")
                showToast("已填入 iDroid 包名")
            }
        }

        container.addView(urlLabel)
        container.addView(urlInput)
        container.addView(pkgLabel)
        container.addView(pkgInput)
        container.addView(idroidPresetButton)

        AlertDialog.Builder(this)
            .setTitle("IPAFetch 设置")
            .setView(container)
            .setPositiveButton("保存并刷新") { _, _ ->
                val rawUrl = urlInput.text?.toString()?.trim().orEmpty()
                val resolvedUrl = normalizeServerUrl(rawUrl)
                if (resolvedUrl == null) {
                    showToast("地址需以 http:// 或 https:// 开头")
                    return@setPositiveButton
                }
                val pkg = pkgInput.text?.toString()?.trim().orEmpty()
                saveSettings(resolvedUrl, pkg)
                webView.loadUrl(resolvedUrl)
            }
            .setNeutralButton("恢复默认") { _, _ ->
                saveSettings(DEFAULT_SERVER_URL, "")
                webView.loadUrl(DEFAULT_SERVER_URL)
                showToast("已恢复默认地址")
            }
            .setNegativeButton("取消", null)
            .show()
    }

    private fun normalizeServerUrl(raw: String): String? {
        if (raw.isBlank()) return DEFAULT_SERVER_URL
        val lower = raw.lowercase(Locale.ROOT)
        if (!lower.startsWith("http://") && !lower.startsWith("https://")) {
            return null
        }
        return raw
    }

    private fun getPrefs() = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    private fun getServerUrl(): String {
        val saved = getPrefs().getString(KEY_SERVER_URL, null)?.trim()
        return if (saved.isNullOrEmpty()) DEFAULT_SERVER_URL else saved
    }

    private fun getTargetPackageName(): String {
        return getPrefs().getString(KEY_TARGET_PACKAGE, null)?.trim().orEmpty()
    }

    private fun saveSettings(serverUrl: String, targetPackage: String) {
        getPrefs().edit()
            .putString(KEY_SERVER_URL, serverUrl)
            .putString(KEY_TARGET_PACKAGE, targetPackage)
            .apply()
    }

    private fun readAppVersionName(): String {
        return try {
            val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                packageManager.getPackageInfo(
                    packageName,
                    PackageManager.PackageInfoFlags.of(0L)
                )
            } else {
                @Suppress("DEPRECATION")
                packageManager.getPackageInfo(packageName, 0)
            }
            info.versionName?.takeIf { it.isNotBlank() } ?: "0.0.0"
        } catch (_: Exception) {
            "0.0.0"
        }
    }

    private fun startNativeDownload(url: String, rawFilename: String) {
        val safeName = sanitizeFileName(rawFilename)
        val lowerUrl = url.lowercase(Locale.ROOT)
        if (!lowerUrl.startsWith("http://") && !lowerUrl.startsWith("https://")) {
            emitDownloadEvent("error", null, "下载地址协议不受支持", url, safeName)
            return
        }

        if (!isDownloading.compareAndSet(false, true)) {
            showToast("当前已有下载任务进行中")
            return
        }

        downloadExecutor.execute {
            var connection: HttpURLConnection? = null
            var tempFile: File? = null
            try {
                val downloadDir = File(cacheDir, DOWNLOAD_CACHE_DIR)
                if (!downloadDir.exists()) {
                    downloadDir.mkdirs()
                }
                cleanOldDownloads(downloadDir)

                val targetFile = File(downloadDir, safeName)
                val partFile = File(downloadDir, "$safeName.part")
                if (partFile.exists()) {
                    partFile.delete()
                }
                tempFile = partFile

                emitDownloadEvent("progress", 0, "正在连接下载地址", url, safeName)
                connection = openConnectionWithRedirects(url)

                val code = connection.responseCode
                if (code !in 200..299) {
                    throw IllegalStateException("服务器返回状态码 $code")
                }

                val totalBytes = connection.contentLengthLong
                var downloadedBytes = 0L
                var lastReportTime = 0L
                var lastReportPercent = -1

                BufferedInputStream(connection.inputStream, BUFFER_SIZE).use { input ->
                    FileOutputStream(partFile).use { output ->
                        val buffer = ByteArray(BUFFER_SIZE)
                        while (true) {
                            if (activityDestroyed.get() || Thread.currentThread().isInterrupted) {
                                throw InterruptedException("下载已取消")
                            }
                            val read = input.read(buffer)
                            if (read == -1) break
                            output.write(buffer, 0, read)
                            downloadedBytes += read

                            val now = System.currentTimeMillis()
                            val percent = if (totalBytes > 0L) {
                                ((downloadedBytes * 100L) / totalBytes).toInt().coerceIn(0, 100)
                            } else {
                                null
                            }

                            val timeDue = now - lastReportTime >= PROGRESS_INTERVAL_MS
                            val stepDue = percent != null && percent - lastReportPercent >= PROGRESS_STEP_PERCENT
                            if (timeDue || stepDue) {
                                val msg = if (percent != null) {
                                    "已下载 $percent%"
                                } else {
                                    "已下载 ${formatBytes(downloadedBytes)}"
                                }
                                emitDownloadEvent("progress", percent, msg, url, safeName)
                                lastReportTime = now
                                if (percent != null) {
                                    lastReportPercent = percent
                                }
                            }
                        }
                        output.flush()
                    }
                }

                if (targetFile.exists()) {
                    targetFile.delete()
                }
                if (!partFile.renameTo(targetFile)) {
                    partFile.copyTo(targetFile, overwrite = true)
                    partFile.delete()
                }
                tempFile = null

                handleInspectedPackage(targetFile, url, safeName)
            } catch (e: Exception) {
                tempFile?.delete()
                if (!activityDestroyed.get()) {
                    val reason = e.message?.takeIf { it.isNotBlank() } ?: "下载失败"
                    emitDownloadEvent("error", null, reason, url, safeName)
                    showToast("下载失败：$reason")
                }
            } finally {
                connection?.disconnect()
                isDownloading.set(false)
            }
        }
    }

    private fun startNativeFetchText(requestId: String, rawUrl: String) {
        val url = rawUrl.trim()
        val lower = url.lowercase(Locale.ROOT)
        if (!lower.startsWith("http://") && !lower.startsWith("https://")) {
            emitNativeFetchCallback(requestId, false, "仅支持 http:// 或 https:// 地址")
            return
        }

        fetchExecutor.execute {
            var connection: HttpURLConnection? = null
            try {
                connection = openConnectionWithRedirects(url, 15_000, 15_000)
                val code = connection.responseCode
                if (code !in 200..299) {
                    emitNativeFetchCallback(requestId, false, "HTTP $code")
                    return@execute
                }
                val maxBytes = 10 * 1024 * 1024
                val declaredLen = connection.contentLengthLong
                if (declaredLen > maxBytes) {
                    emitNativeFetchCallback(requestId, false, "响应体积超过 10MB 上限")
                    return@execute
                }
                val output = java.io.ByteArrayOutputStream()
                BufferedInputStream(connection.inputStream, BUFFER_SIZE).use { input ->
                    val buffer = ByteArray(BUFFER_SIZE)
                    var total = 0
                    while (true) {
                        if (activityDestroyed.get() || Thread.currentThread().isInterrupted) {
                            emitNativeFetchCallback(requestId, false, "请求已取消")
                            return@execute
                        }
                        val read = input.read(buffer)
                        if (read == -1) break
                        total += read
                        if (total > maxBytes) {
                            emitNativeFetchCallback(requestId, false, "响应体积超过 10MB 上限")
                            return@execute
                        }
                        output.write(buffer, 0, read)
                    }
                }
                val text = output.toString(Charsets.UTF_8.name())
                emitNativeFetchCallback(requestId, true, text)
            } catch (e: Exception) {
                emitNativeFetchCallback(requestId, false, e.message?.takeIf { it.isNotBlank() } ?: "网络请求失败")
            } finally {
                connection?.disconnect()
            }
        }
    }

    private fun emitNativeFetchCallback(requestId: String, ok: Boolean, textOrError: String) {
        if (activityDestroyed.get()) return
        val idJson = JSONObject.quote(requestId)
        val payloadJson = JSONObject.quote(textOrError)
        val script =
            "window.__IPAFETCH_NATIVE_FETCH_CB__ && window.__IPAFETCH_NATIVE_FETCH_CB__($idJson, $ok, $payloadJson);"
        runOnUiThread {
            if (!isFinishing && !isDestroyed && ::webView.isInitialized) {
                webView.evaluateJavascript(script, null)
            }
        }
    }

    private fun openConnectionWithRedirects(
        initialUrl: String,
        connectTimeoutMs: Int = 20_000,
        readTimeoutMs: Int = 30_000
    ): HttpURLConnection {
        var currentUrl = initialUrl
        var redirects = 0

        while (true) {
            val parsedUrl = URL(currentUrl)
            val protocol = parsedUrl.protocol.lowercase(Locale.ROOT)
            if (protocol != "http" && protocol != "https") {
                throw IllegalStateException("重定向协议不受支持：$protocol")
            }

            val conn = (parsedUrl.openConnection() as HttpURLConnection).apply {
                connectTimeout = connectTimeoutMs
                readTimeout = readTimeoutMs
                instanceFollowRedirects = false
                requestMethod = "GET"
                setRequestProperty("User-Agent", "IPAFetchAndroid/${readAppVersionName()}")
            }
            conn.connect()

            val code = conn.responseCode
            val isRedirect = code == HttpURLConnection.HTTP_MOVED_TEMP ||
                code == HttpURLConnection.HTTP_MOVED_PERM ||
                code == HttpURLConnection.HTTP_SEE_OTHER ||
                code == 307 ||
                code == 308

            if (!isRedirect) {
                return conn
            }

            val location = conn.getHeaderField("Location")
            conn.disconnect()
            if (location.isNullOrBlank()) {
                throw IllegalStateException("重定向地址为空")
            }
            redirects += 1
            if (redirects > MAX_REDIRECTS) {
                throw IllegalStateException("重定向次数过多")
            }
            currentUrl = URL(URL(currentUrl), location).toString()
        }
    }

    private fun cleanOldDownloads(directory: File) {
        val now = System.currentTimeMillis()
        val files = directory.listFiles()?.filter { it.isFile }?.toMutableList() ?: return

        val iterator = files.iterator()
        while (iterator.hasNext()) {
            val file = iterator.next()
            if (now - file.lastModified() > MAX_CACHE_AGE_MS) {
                file.delete()
                iterator.remove()
            }
        }

        files.sortBy { it.lastModified() }
        while (files.size >= MAX_CACHED_FILES) {
            val oldest = files.removeAt(0)
            oldest.delete()
        }
    }

    private fun showDrmWarningDialog(
        title: String,
        message: String,
        targetFile: File,
        report: IpaDrmReport
    ) {
        AlertDialog.Builder(this)
            .setTitle(title)
            .setMessage(message)
            .setPositiveButton("取消安装") { dialog, _ ->
                dialog.dismiss()
            }
            .setNegativeButton("仍然尝试移交") { _, _ ->
                openDownloadedFile(targetFile, report)
            }
            .setCancelable(true)
            .show()
    }

    private fun openDownloadedFile(file: File, report: IpaDrmReport? = null) {
        if (report != null) {
            emitLocalInstallCallback(file, report)
        }
        val uri = try {
            FileProvider.getUriForFile(this, "$packageName.fileprovider", file)
        } catch (_: Exception) {
            showToast("生成文件共享链接失败")
            return
        }

        val isApk = file.name.lowercase(Locale.ROOT).endsWith(".apk")
        if (isApk) {
            // APK 更新包直接交由安卓系统安装器处理，不移交 iDroid
            val installIntent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            try {
                startActivity(installIntent)
            } catch (_: ActivityNotFoundException) {
                showToast("未找到可用的安卓安装器")
            } catch (_: Exception) {
                showToast("拉起安卓安装器失败")
            }
            return
        }

        val baseIntent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/octet-stream")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }

        val targetPackage = getTargetPackageName()
        if (targetPackage.isNotEmpty()) {
            val directViewIntent = Intent(baseIntent).apply {
                setPackage(targetPackage)
            }
            try {
                startActivity(directViewIntent)
                return
            } catch (_: ActivityNotFoundException) {
                // 降级尝试 ACTION_SEND 移交
            } catch (_: SecurityException) {
                // 降级尝试 ACTION_SEND 移交
            } catch (_: Exception) {
                // 降级尝试 ACTION_SEND 移交
            }

            val directSendIntent = Intent(Intent.ACTION_SEND).apply {
                type = "application/octet-stream"
                putExtra(Intent.EXTRA_STREAM, uri)
                setPackage(targetPackage)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            try {
                startActivity(directSendIntent)
                return
            } catch (_: ActivityNotFoundException) {
                showToast("未找到指定包名，切换为系统选择")
            } catch (_: Exception) {
                showToast("直达打开失败，切换为系统选择")
            }
        }

        try {
            val chooser = Intent.createChooser(baseIntent, "选择 iDroid 或工具导入安装包").apply {
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(chooser)
        } catch (_: ActivityNotFoundException) {
            showToast("未找到可打开安装包的工具")
        } catch (_: Exception) {
            showToast("唤起打开方式失败")
        }
    }

    private fun emitDownloadEvent(
        status: String,
        progress: Int?,
        message: String?,
        url: String,
        filename: String,
        channel: String = "handoff",
        savedPath: String? = null
    ) {
        if (activityDestroyed.get()) return
        val payload = JSONObject().apply {
            put("status", status)
            if (progress != null) put("progress", progress)
            if (!message.isNullOrBlank()) put("message", message)
            put("url", url)
            put("filename", filename)
            put("channel", channel)
            if (!savedPath.isNullOrBlank()) put("savedPath", savedPath)
        }
        val safeJson = payload.toString()
            .replace("\u2028", "\\u2028")
            .replace("\u2029", "\\u2029")

        runOnUiThread {
            if (!isFinishing && !isDestroyed && ::webView.isInitialized) {
                val script =
                    "window.__ipafetchNativeDownloadCallback && window.__ipafetchNativeDownloadCallback($safeJson)"
                webView.evaluateJavascript(script, null)
            }
        }
    }

    private fun sanitizeFileName(raw: String): String {
        val base = raw.trim().substringAfterLast('/').substringAfterLast('\\')
        val cleaned = base.replace(Regex("[^a-zA-Z0-9._-]"), "_").trim('_', '.')
        if (cleaned.isEmpty()) return "app.ipa"
        val limited = if (cleaned.length > 120) cleaned.takeLast(120) else cleaned
        return if (limited.contains('.')) limited else "$limited.ipa"
    }

    private fun formatBytes(bytes: Long): String {
        val mb = bytes / (1024.0 * 1024.0)
        return if (mb >= 1.0) {
            String.format(Locale.ROOT, "%.1f MB", mb)
        } else {
            val kb = bytes / 1024.0
            String.format(Locale.ROOT, "%.0f KB", kb)
        }
    }

    private fun showToast(text: String) {
        runOnUiThread {
            if (!isFinishing && !isDestroyed) {
                Toast.makeText(this, text, Toast.LENGTH_SHORT).show()
            }
        }
    }

    private fun dp(value: Int): Int {
        return TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            resources.displayMetrics
        ).toInt()
    }

    private inner class AndroidBridge {
        @JavascriptInterface
        fun downloadAndOpen(url: String, filename: String) {
            startNativeDownload(url, filename)
        }

        @JavascriptInterface
        fun downloadAndInstallApk(url: String, filename: String) {
            val safeName = if (filename.lowercase(Locale.ROOT).endsWith(".apk")) {
                filename
            } else {
                "$filename.apk"
            }
            startNativeDownload(url, safeName)
        }

        @JavascriptInterface
        fun downloadToPublicDownloads(url: String, filename: String) {
            startPublicDownload(url, filename)
        }

        @JavascriptInterface
        fun readClipboardText(): String {
            return readClipboardTextInternal()
        }

        @JavascriptInterface
        fun fetchText(requestId: String, url: String) {
            startNativeFetchText(requestId, url)
        }

        @JavascriptInterface
        fun getAppVersion(): String {
            return readAppVersionName()
        }

        @JavascriptInterface
        fun openSettings() {
            runOnUiThread {
                if (!isFinishing && !isDestroyed) {
                    showSettingsDialog()
                }
            }
        }

        @JavascriptInterface
        fun pickLocalIpa() {
            runOnUiThread {
                if (!isFinishing && !isDestroyed) {
                    try {
                        localIpaPickerLauncher.launch(arrayOf("*/*"))
                    } catch (_: ActivityNotFoundException) {
                        showToast("未找到可用的文件选择器")
                    }
                }
            }
        }

        @JavascriptInterface
        fun getExternalBrowserInfo(): String {
            return JSONObject().apply {
                put("firefoxInstalled", isFirefoxInstalled())
            }.toString()
        }

        @JavascriptInterface
        fun openExternalUrl(url: String, preferFirefox: Boolean) {
            runOnUiThread {
                if (!isFinishing && !isDestroyed) {
                    openExternalUrlWithPreference(url, preferFirefox)
                }
            }
        }
    }
}
