package com.therenery.ipafetch

import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.util.Locale

class LocalIpaHandoff(
    private val activity: AppCompatActivity,
    private val downloadManager: IpaDownloadManager,
    private val getTargetPackageName: () -> String,
    private val emitDownloadEvent: (
        status: String,
        progress: Int?,
        message: String?,
        url: String,
        filename: String,
        channel: String,
        savedPath: String?
    ) -> Unit,
    private val emitLocalInstallCallback: (file: File, report: IpaDrmReport) -> Unit,
    private val onDeepLink: (String) -> Unit,
    private val showToast: (String) -> Unit
) {
    companion object {
        private const val IDROID_PACKAGE = "dev.idroid.panel"
        private const val IDROID_INSTALL_ACTIVITY = "dev.idroid.panel.InstallActivity"
    }

    @Volatile private var pendingLocalIpaUri: Uri? = null

    fun captureIncomingIntent(intent: Intent?) {
        if (intent == null) return
        val action = intent.action
        val data = intent.data
        if (data != null && data.scheme?.equals("ipafetch", ignoreCase = true) == true) {
            onDeepLink(data.toString())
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

    fun processPendingLocalIpa() {
        val uri = pendingLocalIpaUri ?: return
        pendingLocalIpaUri = null
        inspectAndHandoffLocalUri(uri)
    }

    fun inspectAndHandoffLocalUri(uri: Uri) {
        val displayName = resolveDisplayName(uri)
        downloadManager.copyLocalUriToCache(uri, displayName)
    }

    fun handleInspectedPackage(targetFile: File, url: String, safeName: String) {
        val isApkFile = targetFile.name.lowercase(Locale.ROOT).endsWith(".apk")
        if (isApkFile) {
            emitDownloadEvent("done", 100, "下载完成，正在拉起系统安装器", url, safeName, "handoff", null)
            activity.runOnUiThread {
                if (!activity.isFinishing && !activity.isDestroyed) {
                    openDownloadedFile(targetFile, null)
                }
            }
            return
        }

        val report = IpaDrmInspector.inspect(targetFile)
        when (report.status) {
            IpaDrmStatus.DECRYPTED -> {
                emitDownloadEvent("done", 100, "已通过明文校验，正在移交 iDroid", url, safeName, "handoff", null)
                activity.runOnUiThread {
                    if (!activity.isFinishing && !activity.isDestroyed) {
                        showToast("已通过明文校验，正在移交 iDroid")
                        openDownloadedFile(targetFile, report)
                    }
                }
            }
            IpaDrmStatus.UNKNOWN -> {
                emitDownloadEvent("done", 100, "下载完成，正在打开安装工具", url, safeName, "handoff", null)
                activity.runOnUiThread {
                    if (!activity.isFinishing && !activity.isDestroyed) {
                        openDownloadedFile(targetFile, report)
                    }
                }
            }
            IpaDrmStatus.ENCRYPTED -> {
                emitDownloadEvent("done", 100, "检测到 FairPlay 加密包，等待确认", url, safeName, "handoff", null)
                activity.runOnUiThread {
                    if (!activity.isFinishing && !activity.isDestroyed) {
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
                emitDownloadEvent("done", 100, "检测到 32 位应用，等待确认", url, safeName, "handoff", null)
                activity.runOnUiThread {
                    if (!activity.isFinishing && !activity.isDestroyed) {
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

    fun buildLocalInstallPayload(file: File, report: IpaDrmReport): String {
        val payload = JSONObject().apply {
            if (!report.bundleId.isNullOrBlank()) put("bundleId", report.bundleId)
            if (!report.version.isNullOrBlank()) put("version", report.version)
            if (!report.appName.isNullOrBlank()) put("name", report.appName)
            put("drmStatus", report.status.name)
            put("filename", file.name)
        }
        return payload.toString()
            .replace("\u2028", "\\u2028")
            .replace("\u2029", "\\u2029")
    }

    private fun resolveDisplayName(uri: Uri): String {
        try {
            activity.contentResolver.query(
                uri,
                arrayOf(OpenableColumns.DISPLAY_NAME),
                null,
                null,
                null
            )?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (idx >= 0) {
                        val name = cursor.getString(idx)?.trim()
                        if (!name.isNullOrEmpty()) return downloadManager.sanitizeFileName(name)
                    }
                }
            }
        } catch (_: Exception) {
            // 忽略元数据查询异常，回退 URI 路径名
        }
        val segment = uri.lastPathSegment?.substringAfterLast('/')?.trim().orEmpty()
        return downloadManager.sanitizeFileName(if (segment.isNotEmpty()) segment else "local_app.ipa")
    }

    private fun showDrmWarningDialog(
        title: String,
        message: String,
        targetFile: File,
        report: IpaDrmReport
    ) {
        AlertDialog.Builder(activity)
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
            FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", file)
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
                activity.startActivity(installIntent)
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
                activity.startActivity(directViewIntent)
                return
            } catch (_: ActivityNotFoundException) {
                // 降级尝试 ACTION_SEND 移交
            } catch (_: SecurityException) {
                // 降级尝试 ACTION_SEND 移交
            } catch (_: Exception) {
                // 降级尝试 ACTION_SEND 移交
            }

            if (targetPackage == IDROID_PACKAGE) {
                val explicitSendIntent = Intent(Intent.ACTION_SEND).apply {
                    type = "application/octet-stream"
                    putExtra(Intent.EXTRA_STREAM, uri)
                    component = ComponentName(IDROID_PACKAGE, IDROID_INSTALL_ACTIVITY)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                try {
                    activity.startActivity(explicitSendIntent)
                    return
                } catch (_: ActivityNotFoundException) {
                    // 目标组件不存在时回退至仅指定包名
                } catch (_: SecurityException) {
                    // 目标组件无法直达时回退至仅指定包名
                } catch (_: Exception) {
                    // 目标组件异常时回退至仅指定包名
                }
            }

            val directSendIntent = Intent(Intent.ACTION_SEND).apply {
                type = "application/octet-stream"
                putExtra(Intent.EXTRA_STREAM, uri)
                setPackage(targetPackage)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            try {
                activity.startActivity(directSendIntent)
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
            activity.startActivity(chooser)
        } catch (_: ActivityNotFoundException) {
            showToast("未找到可打开安装包的工具")
        } catch (_: Exception) {
            showToast("唤起打开方式失败")
        }
    }
}
