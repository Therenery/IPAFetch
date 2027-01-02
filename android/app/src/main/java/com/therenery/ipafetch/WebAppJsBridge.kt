package com.therenery.ipafetch

import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.util.Log
import androidx.appcompat.app.AppCompatActivity
import androidx.webkit.JavaScriptReplyProxy
import org.json.JSONObject
import java.util.Locale

class WebAppJsBridge(
    private val activity: AppCompatActivity,
    private val downloadManager: IpaDownloadManager,
    private val readClipboardTextInternal: () -> String,
    private val readAppVersionName: () -> String,
    private val getCurrentPageUrl: () -> String?,
    private val getAllowedServerUrl: () -> String,
    private val emitNativeFetchCallback: (requestId: String, ok: Boolean, textOrError: String) -> Unit,
    private val onOpenSettings: () -> Unit,
    private val onPickLocalIpa: () -> Unit,
    private val showToast: (String) -> Unit
) {
    companion object {
        const val FIREFOX_PACKAGE = "org.mozilla.firefox"
        private const val TAG = "IPAFetchJsBridge"
    }

    private fun isTrustedOrigin(action: String): Boolean {
        val pageUrl = getCurrentPageUrl()
        val allowedUrl = getAllowedServerUrl()
        val allowed = WebOriginGuard.isSameOrigin(pageUrl, allowedUrl)
        if (!allowed) {
            Log.w(TAG, "Blocked cross-origin JS bridge call: $action from $pageUrl")
        }
        return allowed
    }

    fun buildRuntimeInfoScript(): String {
        val info = JSONObject().apply {
            put("version", readAppVersionName())
            put("firefoxInstalled", isFirefoxInstalled())
        }
        val safeJson = info.toString()
            .replace("\u2028", "\\u2028")
            .replace("\u2029", "\\u2029")
        return "(function(){ window.__IPAFETCH_ANDROID_INFO__ = $safeJson; })();"
    }

    fun handleWebMessage(rawData: String?, replyProxy: JavaScriptReplyProxy) {
        if (rawData.isNullOrBlank()) return
        val payload = try {
            JSONObject(rawData)
        } catch (_: Exception) {
            Log.w(TAG, "Ignored malformed web message payload")
            return
        }

        val action = payload.optString("action", "").trim()
        when (action) {
            "downloadAndOpen" -> {
                val url = payload.optString("url", "")
                val filename = payload.optString("filename", "app.ipa")
                downloadAndOpen(url, filename)
            }
            "downloadAndInstallApk" -> {
                val url = payload.optString("url", "")
                val filename = payload.optString("filename", "app.apk")
                downloadAndInstallApk(url, filename)
            }
            "downloadToPublicDownloads" -> {
                val url = payload.optString("url", "")
                val filename = payload.optString("filename", "app.ipa")
                downloadToPublicDownloads(url, filename)
            }
            "readClipboardText" -> {
                val requestId = payload.optString("requestId", "")
                val text = readClipboardText()
                val reply = JSONObject().apply {
                    put("type", "clipboard")
                    put("requestId", requestId)
                    put("text", text)
                }.toString()
                replyProxy.postMessage(reply)
            }
            "fetchText" -> {
                val requestId = payload.optString("requestId", "")
                val url = payload.optString("url", "")
                if (requestId.isNotEmpty()) {
                    fetchText(requestId, url)
                }
            }
            "openSettings" -> openSettings()
            "pickLocalIpa" -> pickLocalIpa()
            "openExternalUrl" -> {
                val url = payload.optString("url", "")
                val preferFirefox = payload.optBoolean("preferFirefox", false)
                openExternalUrl(url, preferFirefox)
            }
            else -> {
                Log.w(TAG, "Ignored unknown web message action: $action")
            }
        }
    }

    fun downloadAndOpen(url: String, filename: String) {
        if (!isTrustedOrigin("downloadAndOpen")) return
        downloadManager.startNativeDownload(url, filename)
    }

    fun downloadAndInstallApk(url: String, filename: String) {
        if (!isTrustedOrigin("downloadAndInstallApk")) return
        val safeName = if (filename.lowercase(Locale.ROOT).endsWith(".apk")) {
            filename
        } else {
            "$filename.apk"
        }
        downloadManager.startNativeDownload(url, safeName)
    }

    fun downloadToPublicDownloads(url: String, filename: String) {
        if (!isTrustedOrigin("downloadToPublicDownloads")) return
        downloadManager.startPublicDownload(url, filename)
    }

    fun readClipboardText(): String {
        if (!isTrustedOrigin("readClipboardText")) return ""
        return readClipboardTextInternal()
    }

    fun fetchText(requestId: String, url: String) {
        if (!isTrustedOrigin("fetchText")) {
            emitNativeFetchCallback(requestId, false, "非同源页面禁止调用原生请求")
            return
        }
        downloadManager.startNativeFetchText(requestId, url)
    }

    fun openSettings() {
        if (!isTrustedOrigin("openSettings")) return
        activity.runOnUiThread {
            if (!activity.isFinishing && !activity.isDestroyed) {
                onOpenSettings()
            }
        }
    }

    fun pickLocalIpa() {
        if (!isTrustedOrigin("pickLocalIpa")) return
        activity.runOnUiThread {
            if (!activity.isFinishing && !activity.isDestroyed) {
                onPickLocalIpa()
            }
        }
    }

    fun openExternalUrl(url: String, preferFirefox: Boolean) {
        if (!isTrustedOrigin("openExternalUrl")) return
        activity.runOnUiThread {
            if (!activity.isFinishing && !activity.isDestroyed) {
                openExternalUrlWithPreference(url, preferFirefox)
            }
        }
    }

    fun isFirefoxInstalled(): Boolean {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                activity.packageManager.getPackageInfo(
                    FIREFOX_PACKAGE,
                    PackageManager.PackageInfoFlags.of(0L)
                )
            } else {
                @Suppress("DEPRECATION")
                activity.packageManager.getPackageInfo(FIREFOX_PACKAGE, 0)
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    fun openExternalUrlWithPreference(rawUrl: String, preferFirefox: Boolean) {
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
                activity.startActivity(ffIntent)
                return
            } catch (_: Exception) {
                // 异常时回退系统默认浏览器
            }
        }
        openExternalUrl(uri)
    }

    fun openExternalUrl(uri: Uri) {
        val intent = Intent(Intent.ACTION_VIEW, uri).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        try {
            activity.startActivity(intent)
        } catch (_: ActivityNotFoundException) {
            showToast("未找到可打开此链接的应用")
        } catch (_: Exception) {
            showToast("打开外部链接失败")
        }
    }
}
