package com.therenery.ipafetch

import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

class IpaDownloadManager(
    private val context: Context,
    private val getVersionName: () -> String,
    private val isDestroyed: () -> Boolean,
    private val emitDownloadEvent: (
        status: String,
        progress: Int?,
        message: String?,
        url: String,
        filename: String,
        channel: String,
        savedPath: String?
    ) -> Unit,
    private val emitNativeFetchCallback: (requestId: String, ok: Boolean, textOrError: String) -> Unit,
    private val onPackageDownloaded: (file: File, url: String, safeName: String) -> Unit,
    private val showToast: (String) -> Unit
) {
    companion object {
        const val DOWNLOAD_CACHE_DIR = "ipa_downloads"
        private const val MAX_CACHE_AGE_MS = 24L * 60L * 60L * 1000L
        private const val MAX_CACHED_FILES = 3
        private const val PROGRESS_INTERVAL_MS = 300L
        private const val PROGRESS_STEP_PERCENT = 2
        private const val MAX_REDIRECTS = 5
        private const val BUFFER_SIZE = 16 * 1024
        private const val MAX_FETCH_TEXT_BYTES = 10 * 1024 * 1024
        private const val MAX_DOWNLOAD_BYTES = 4L * 1024L * 1024L * 1024L
        private const val MIN_FREE_SPACE_BYTES = 64L * 1024L * 1024L
        private const val SPACE_CHECK_INTERVAL_BYTES = 4L * 1024L * 1024L
    }

    private val downloadExecutor = Executors.newSingleThreadExecutor()
    private val fetchExecutor = Executors.newCachedThreadPool()
    private val isDownloading = AtomicBoolean(false)

    fun shutdown() {
        downloadExecutor.shutdownNow()
        fetchExecutor.shutdownNow()
    }

    fun copyLocalUriToCache(uri: Uri, displayName: String) {
        val safeName = sanitizeFileName(displayName)
        val sourceUrl = uri.toString()
        if (!isDownloading.compareAndSet(false, true)) {
            showToast("当前已有任务进行中，请稍候")
            return
        }

        downloadExecutor.execute {
            var tempFile: File? = null
            try {
                val downloadDir = ensureDownloadDir()
                val targetFile = File(downloadDir, safeName)
                val partFile = File(downloadDir, "$safeName.part")
                if (partFile.exists()) partFile.delete()
                tempFile = partFile

                emitDownloadEvent("progress", 0, "正在读取本地安装包", sourceUrl, safeName, "handoff", null)
                ensureSufficientSpace(downloadDir, -1L)
                val inputStream = context.contentResolver.openInputStream(uri)
                    ?: throw IllegalStateException("无法读取所选本地文件")
                var copiedBytes = 0L
                var nextSpaceCheckAt = SPACE_CHECK_INTERVAL_BYTES
                BufferedInputStream(inputStream, BUFFER_SIZE).use { input ->
                    FileOutputStream(partFile).use { output ->
                        val buffer = ByteArray(BUFFER_SIZE)
                        while (true) {
                            if (isDestroyed() || Thread.currentThread().isInterrupted) {
                                throw InterruptedException("导入已取消")
                            }
                            val read = input.read(buffer)
                            if (read == -1) break
                            copiedBytes += read
                            if (copiedBytes > MAX_DOWNLOAD_BYTES) {
                                throw IllegalStateException("安装包体积超过 4GB 上限")
                            }
                            if (copiedBytes >= nextSpaceCheckAt) {
                                if (downloadDir.usableSpace < MIN_FREE_SPACE_BYTES) {
                                    throw IllegalStateException("设备剩余存储空间不足")
                                }
                                nextSpaceCheckAt = copiedBytes + SPACE_CHECK_INTERVAL_BYTES
                            }
                            output.write(buffer, 0, read)
                        }
                        output.flush()
                    }
                }

                replaceFile(partFile, targetFile)
                tempFile = null
                onPackageDownloaded(targetFile, sourceUrl, safeName)
            } catch (e: Exception) {
                tempFile?.delete()
                if (!isDestroyed()) {
                    val reason = e.message?.takeIf { it.isNotBlank() } ?: "本地导入失败"
                    emitDownloadEvent("error", null, reason, sourceUrl, safeName, "handoff", null)
                    showToast("导入失败：$reason")
                }
            } finally {
                isDownloading.set(false)
            }
        }
    }

    fun startNativeDownload(url: String, rawFilename: String) {
        val safeName = sanitizeFileName(rawFilename)
        val lowerUrl = url.lowercase(Locale.ROOT)
        if (!lowerUrl.startsWith("http://") && !lowerUrl.startsWith("https://")) {
            emitDownloadEvent("error", null, "下载地址协议不受支持", url, safeName, "handoff", null)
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
                val downloadDir = ensureDownloadDir()
                val targetFile = File(downloadDir, safeName)
                val partFile = File(downloadDir, "$safeName.part")
                if (partFile.exists()) {
                    partFile.delete()
                }
                tempFile = partFile

                emitDownloadEvent("progress", 0, "正在连接下载地址", url, safeName, "handoff", null)
                connection = openConnectionWithRedirects(url)

                val code = connection.responseCode
                if (code !in 200..299) {
                    throw IllegalStateException("服务器返回状态码 $code")
                }

                val totalBytes = connection.contentLengthLong
                if (totalBytes > MAX_DOWNLOAD_BYTES) {
                    throw IllegalStateException("安装包体积超过 4GB 上限")
                }
                ensureSufficientSpace(downloadDir, totalBytes)
                var downloadedBytes = 0L
                var nextSpaceCheckAt = SPACE_CHECK_INTERVAL_BYTES
                var lastReportTime = 0L
                var lastReportPercent = -1

                BufferedInputStream(connection.inputStream, BUFFER_SIZE).use { input ->
                    FileOutputStream(partFile).use { output ->
                        val buffer = ByteArray(BUFFER_SIZE)
                        while (true) {
                            if (isDestroyed() || Thread.currentThread().isInterrupted) {
                                throw InterruptedException("下载已取消")
                            }
                            val read = input.read(buffer)
                            if (read == -1) break
                            downloadedBytes += read
                            if (downloadedBytes > MAX_DOWNLOAD_BYTES) {
                                throw IllegalStateException("安装包体积超过 4GB 上限")
                            }
                            if (downloadedBytes >= nextSpaceCheckAt) {
                                if (downloadDir.usableSpace < MIN_FREE_SPACE_BYTES) {
                                    throw IllegalStateException("设备剩余存储空间不足")
                                }
                                nextSpaceCheckAt = downloadedBytes + SPACE_CHECK_INTERVAL_BYTES
                            }
                            output.write(buffer, 0, read)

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
                                emitDownloadEvent("progress", percent, msg, url, safeName, "handoff", null)
                                lastReportTime = now
                                if (percent != null) {
                                    lastReportPercent = percent
                                }
                            }
                        }
                        output.flush()
                    }
                }

                replaceFile(partFile, targetFile)
                tempFile = null
                onPackageDownloaded(targetFile, url, safeName)
            } catch (e: Exception) {
                tempFile?.delete()
                if (!isDestroyed()) {
                    val reason = e.message?.takeIf { it.isNotBlank() } ?: "下载失败"
                    emitDownloadEvent("error", null, reason, url, safeName, "handoff", null)
                    showToast("下载失败：$reason")
                }
            } finally {
                connection?.disconnect()
                isDownloading.set(false)
            }
        }
    }

    fun startPublicDownload(url: String, rawFilename: String) {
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
                if (totalBytes > MAX_DOWNLOAD_BYTES) {
                    throw IllegalStateException("安装包体积超过 4GB 上限")
                }
                val relativeDisplayPath = "Downloads/IPAFetch/$safeName"
                var savedDisplayPath = relativeDisplayPath
                var downloadedBytes = 0L
                var nextSpaceCheckAt = SPACE_CHECK_INTERVAL_BYTES
                var lastReportTime = 0L
                var lastReportPercent = -1
                var spaceCheckDir: File = context.cacheDir

                val outputStream = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    spaceCheckDir = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: context.cacheDir
                    ensureSufficientSpace(spaceCheckDir, totalBytes)
                    val values = ContentValues().apply {
                        put(MediaStore.Downloads.DISPLAY_NAME, safeName)
                        put(MediaStore.Downloads.MIME_TYPE, "application/octet-stream")
                        put(MediaStore.Downloads.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/IPAFetch")
                        put(MediaStore.Downloads.IS_PENDING, 1)
                    }
                    val uri = context.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                        ?: throw IllegalStateException("无法创建下载目录文件")
                    mediaStoreUri = uri
                    context.contentResolver.openOutputStream(uri)
                        ?: throw IllegalStateException("无法写入下载目录文件")
                } else {
                    val publicBase = try {
                        @Suppress("DEPRECATION")
                        File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "IPAFetch")
                    } catch (_: Exception) {
                        File(context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "IPAFetch")
                    }
                    val targetDir = if (publicBase.exists() || publicBase.mkdirs()) {
                        publicBase
                    } else {
                        val fallback = File(context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "IPAFetch")
                        fallback.mkdirs()
                        savedDisplayPath = fallback.absolutePath + "/$safeName"
                        fallback
                    }
                    spaceCheckDir = targetDir
                    ensureSufficientSpace(spaceCheckDir, totalBytes)
                    FileOutputStream(File(targetDir, safeName))
                }

                BufferedInputStream(connection.inputStream, BUFFER_SIZE).use { input ->
                    outputStream.use { output ->
                        val buffer = ByteArray(BUFFER_SIZE)
                        while (true) {
                            if (isDestroyed() || Thread.currentThread().isInterrupted) {
                                throw InterruptedException("下载已取消")
                            }
                            val read = input.read(buffer)
                            if (read == -1) break
                            downloadedBytes += read
                            if (downloadedBytes > MAX_DOWNLOAD_BYTES) {
                                throw IllegalStateException("安装包体积超过 4GB 上限")
                            }
                            if (downloadedBytes >= nextSpaceCheckAt) {
                                if (spaceCheckDir.usableSpace < MIN_FREE_SPACE_BYTES) {
                                    throw IllegalStateException("设备剩余存储空间不足")
                                }
                                nextSpaceCheckAt = downloadedBytes + SPACE_CHECK_INTERVAL_BYTES
                            }
                            output.write(buffer, 0, read)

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
                    context.contentResolver.update(mediaStoreUri, completeValues, null, null)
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
                        context.contentResolver.delete(mediaStoreUri, null, null)
                    } catch (_: Exception) {
                    }
                }
                if (!isDestroyed()) {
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

    fun startNativeFetchText(requestId: String, rawUrl: String) {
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
                val declaredLen = connection.contentLengthLong
                if (declaredLen > MAX_FETCH_TEXT_BYTES) {
                    emitNativeFetchCallback(requestId, false, "响应体积超过 10MB 上限")
                    return@execute
                }
                val output = ByteArrayOutputStream()
                BufferedInputStream(connection.inputStream, BUFFER_SIZE).use { input ->
                    val buffer = ByteArray(BUFFER_SIZE)
                    var total = 0
                    while (true) {
                        if (isDestroyed() || Thread.currentThread().isInterrupted) {
                            emitNativeFetchCallback(requestId, false, "请求已取消")
                            return@execute
                        }
                        val read = input.read(buffer)
                        if (read == -1) break
                        total += read
                        if (total > MAX_FETCH_TEXT_BYTES) {
                            emitNativeFetchCallback(requestId, false, "响应体积超过 10MB 上限")
                            return@execute
                        }
                        output.write(buffer, 0, read)
                    }
                }
                val text = output.toString(Charsets.UTF_8.name())
                emitNativeFetchCallback(requestId, true, text)
            } catch (e: Exception) {
                emitNativeFetchCallback(
                    requestId,
                    false,
                    e.message?.takeIf { it.isNotBlank() } ?: "网络请求失败"
                )
            } finally {
                connection?.disconnect()
            }
        }
    }

    fun sanitizeFileName(raw: String): String {
        val base = raw.trim().substringAfterLast('/').substringAfterLast('\\')
        val cleaned = base.replace(Regex("[^a-zA-Z0-9._-]"), "_").trim('_', '.')
        if (cleaned.isEmpty()) return "app.ipa"
        val limited = if (cleaned.length > 120) cleaned.takeLast(120) else cleaned
        return if (limited.contains('.')) limited else "$limited.ipa"
    }

    private fun ensureSufficientSpace(directory: File, expectedBytes: Long) {
        val usable = directory.usableSpace
        if (usable <= 0L) return
        val required = if (expectedBytes > 0L) {
            minOf(expectedBytes, MAX_DOWNLOAD_BYTES) + MIN_FREE_SPACE_BYTES
        } else {
            MIN_FREE_SPACE_BYTES
        }
        if (usable < required) {
            throw IllegalStateException("设备剩余存储空间不足")
        }
    }

    private fun ensureDownloadDir(): File {
        val downloadDir = File(context.cacheDir, DOWNLOAD_CACHE_DIR)
        if (!downloadDir.exists()) {
            downloadDir.mkdirs()
        }
        cleanOldDownloads(downloadDir)
        return downloadDir
    }

    private fun replaceFile(partFile: File, targetFile: File) {
        if (targetFile.exists()) {
            targetFile.delete()
        }
        if (!partFile.renameTo(targetFile)) {
            partFile.copyTo(targetFile, overwrite = true)
            partFile.delete()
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
                setRequestProperty("User-Agent", "IPAFetchAndroid/${getVersionName()}")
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

    private fun formatBytes(bytes: Long): String {
        val mb = bytes / (1024.0 * 1024.0)
        return if (mb >= 1.0) {
            String.format(Locale.ROOT, "%.1f MB", mb)
        } else {
            val kb = bytes / 1024.0
            String.format(Locale.ROOT, "%.0f KB", kb)
        }
    }
}
