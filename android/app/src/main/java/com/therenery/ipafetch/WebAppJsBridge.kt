package com.therenery.ipafetch

import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.util.Log
import android.webkit.JavascriptInterface
import androidx.appcompat.app.AppCompatActivity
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

    @JavascriptInterface
    fun downloadAndOpen(url: String, filename: String) {
        if (!isTrustedOrigin("downloadAndOpen")) return
        downloadManager.startNativeDownload(url, filename)
    }

    @JavascriptInterface
    fun downloadAndInstallApk(url: String, filename: String) {
        if (!isTrustedOrigin("downloadAndInstallApk")) return
        val safeName = if (filename.lowercase(Locale.ROOT).endsWith(".apk")) {
            filename
        } else {
            "$filename.apk"
        }
        downloadManager.startNativeDownload(url, safeName)
    }

    @JavascriptInterface
    fun downloadToPublicDownloads(url: String, filename: String) {
        if (!isTrustedOrigin("downloadToPublicDownloads")) return
        downloadManager.startPublicDownload(url, filename)
    }

    @JavascriptInterface
    fun readClipboardText(): String {
        if (!isTrustedOrigin("readClipboardText")) return ""
        return readClipboardTextInternal()
    }

    @JavascriptInterface
    fun fetchText(requestId: String, url: String) {
        if (!isTrustedOrigin("fetchText")) {
            emitNativeFetchCallback(requestId, false, "非同源页面禁止调用原生请求")
            return
        }
        downloadManager.startNativeFetchText(requestId, url)
    }

    @JavascriptInterface
    fun getAppVersion(): String {
        return readAppVersionName()
    }

    @JavascriptInterface
    fun openSettings() {
        if (!isTrustedOrigin("openSettings")) return
        activity.runOnUiThread {
            if (!activity.isFinishing && !activity.isDestroyed) {
                onOpenSettings()
            }
        }
    }

    @JavascriptInterface
    fun pickLocalIpa() {
        if (!isTrustedOrigin("pickLocalIpa")) return
        activity.runOnUiThread {
            if (!activity.isFinishing && !activity.isDestroyed) {
                onPickLocalIpa()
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
