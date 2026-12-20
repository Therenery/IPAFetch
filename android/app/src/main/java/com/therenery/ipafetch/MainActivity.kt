package com.therenery.ipafetch

import android.annotation.SuppressLint
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.text.InputType
import android.util.TypedValue
import android.view.Gravity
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
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.cos
import kotlin.math.sin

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
    }

    private lateinit var webView: WebView
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private val downloadExecutor = Executors.newSingleThreadExecutor()
    private val isDownloading = AtomicBoolean(false)
    private val activityDestroyed = AtomicBoolean(false)

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = filePathCallback ?: return@registerForActivityResult
        filePathCallback = null

        val uris = extractChooserUris(result.resultCode, result.data)
        callback.onReceiveValue(uris)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)

        val rootContainer = FrameLayout(this)
        val isDark =
            (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
                Configuration.UI_MODE_NIGHT_YES
        rootContainer.setBackgroundColor(if (isDark) Color.parseColor("#0F172A") else Color.WHITE)

        ViewCompat.setOnApplyWindowInsetsListener(rootContainer) { view, windowInsets ->
            val bars = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            )
            val ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime())
            val bottomInset = maxOf(bars.bottom, ime.bottom)
            view.setPadding(bars.left, bars.top, bars.right, bottomInset)
            windowInsets
        }

        webView = WebView(this)
        configureWebView(webView)
        rootContainer.addView(
            webView,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        )

        val settingsButton = createSettingsButton()
        val buttonSize = dp(42)
        val buttonParams = FrameLayout.LayoutParams(buttonSize, buttonSize).apply {
            gravity = Gravity.BOTTOM or Gravity.END
            marginEnd = dp(14)
            bottomMargin = dp(78)
        }
        rootContainer.addView(settingsButton, buttonParams)

        setContentView(rootContainer)
        ViewCompat.requestApplyInsets(rootContainer)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })

        webView.loadUrl(getServerUrl())
    }

    override fun onDestroy() {
        activityDestroyed.set(true)
        filePathCallback?.onReceiveValue(null)
        filePathCallback = null
        downloadExecutor.shutdownNow()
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

                if (request.isForMainFrame && !request.isRedirect && shouldOpenInExternalBrowser(uri)) {
                    openExternalUrl(uri)
                    return true
                }

                return false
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
        return path.endsWith(".ipa") || path.endsWith(".tipa")
    }

    private fun isPackageFile(url: String, fileName: String): Boolean {
        val cleanUrl = url.lowercase(Locale.ROOT).substringBefore('?').substringBefore('#')
        val lowerName = fileName.lowercase(Locale.ROOT)
        return lowerName.endsWith(".ipa") ||
            lowerName.endsWith(".tipa") ||
            cleanUrl.endsWith(".ipa") ||
            cleanUrl.endsWith(".tipa")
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

    private fun createSettingsButton(): ImageButton {
        return ImageButton(this).apply {
            contentDescription = "应用设置"
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(Color.argb(148, 30, 41, 59))
                setStroke(dp(1), Color.argb(90, 255, 255, 255))
            }
            setImageDrawable(GearDrawable(Color.WHITE))
            val pad = dp(10)
            setPadding(pad, pad, pad, pad)
            elevation = dp(4).toFloat()
            setOnClickListener { showSettingsDialog() }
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

                emitDownloadEvent("done", 100, "下载完成，正在打开安装工具", url, safeName)
                runOnUiThread {
                    if (!isFinishing && !isDestroyed) {
                        openDownloadedFile(targetFile)
                    }
                }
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

    private fun openConnectionWithRedirects(initialUrl: String): HttpURLConnection {
        var currentUrl = initialUrl
        var redirects = 0

        while (true) {
            val parsedUrl = URL(currentUrl)
            val protocol = parsedUrl.protocol.lowercase(Locale.ROOT)
            if (protocol != "http" && protocol != "https") {
                throw IllegalStateException("重定向协议不受支持：$protocol")
            }

            val conn = (parsedUrl.openConnection() as HttpURLConnection).apply {
                connectTimeout = 20_000
                readTimeout = 30_000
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

    private fun openDownloadedFile(file: File) {
        val uri = try {
            FileProvider.getUriForFile(this, "$packageName.fileprovider", file)
        } catch (_: Exception) {
            showToast("生成文件共享链接失败")
            return
        }

        val baseIntent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/octet-stream")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }

        val targetPackage = getTargetPackageName()
        if (targetPackage.isNotEmpty()) {
            val directIntent = Intent(baseIntent).apply {
                setPackage(targetPackage)
            }
            try {
                startActivity(directIntent)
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
        filename: String
    ) {
        if (activityDestroyed.get()) return
        val payload = JSONObject().apply {
            put("status", status)
            if (progress != null) put("progress", progress)
            if (!message.isNullOrBlank()) put("message", message)
            put("url", url)
            put("filename", filename)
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
        fun getAppVersion(): String {
            return readAppVersionName()
        }
    }

    private class GearDrawable(color: Int) : Drawable() {
        private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            this.color = color
            style = Paint.Style.STROKE
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
        }

        override fun draw(canvas: Canvas) {
            val b = bounds
            val cx = b.exactCenterX()
            val cy = b.exactCenterY()
            val size = minOf(b.width(), b.height()).toFloat()
            if (size <= 0f) return

            paint.strokeWidth = size * 0.11f
            val ringRadius = size * 0.25f
            val innerTick = size * 0.31f
            val outerTick = size * 0.43f

            canvas.drawCircle(cx, cy, ringRadius, paint)
            for (i in 0 until 8) {
                val angle = Math.toRadians(i * 45.0)
                val sx = cx + (cos(angle) * innerTick).toFloat()
                val sy = cy + (sin(angle) * innerTick).toFloat()
                val ex = cx + (cos(angle) * outerTick).toFloat()
                val ey = cy + (sin(angle) * outerTick).toFloat()
                canvas.drawLine(sx, sy, ex, ey, paint)
            }
        }

        override fun setAlpha(alpha: Int) {
            paint.alpha = alpha
            invalidateSelf()
        }

        override fun setColorFilter(colorFilter: ColorFilter?) {
            paint.colorFilter = colorFilter
            invalidateSelf()
        }

        @Deprecated("Deprecated in Java")
        override fun getOpacity(): Int = PixelFormat.TRANSLUCENT
    }
}
