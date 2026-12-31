package com.therenery.ipafetch

import java.io.ByteArrayOutputStream
import java.io.EOFException
import java.io.File
import java.io.InputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Locale
import java.util.zip.ZipEntry
import java.util.zip.ZipFile

enum class IpaDrmStatus {
    DECRYPTED,
    ENCRYPTED,
    UNSUPPORTED_32BIT,
    UNKNOWN
}

data class IpaDrmReport(
    val status: IpaDrmStatus,
    val executableEntry: String? = null,
    val detail: String? = null,
    val bundleId: String? = null,
    val version: String? = null,
    val appName: String? = null
)

/**
 * 流式检测 .ipa/.tipa 中主 Mach-O 可执行文件的 FairPlay 加密状态（cryptid）、ARM64 架构支持，
 * 并同时兼容明文 XML plist 与苹果二进制 bplist00 提取包名、版本与显示名称元数据。
 * 仅通过 ZipFile 读取少量头部字节，不解压整个压缩包到磁盘。
 */
object IpaDrmInspector {

    private const val MAX_INFO_PLIST_BYTES = 512 * 1024
    private const val MAX_HEADER_READ_BYTES = 128 * 1024
    private const val MAX_FAT_ARCH_COUNT = 16
    private const val MAX_BPLIST_OBJECTS = 8192

    private const val MH_MAGIC = 0xFEEDFACE.toInt()
    private const val MH_CIGAM = 0xCEFAEDFE.toInt()
    private const val MH_MAGIC_64 = 0xFEEDFACF.toInt()
    private const val MH_CIGAM_64 = 0xCFFAEDFE.toInt()

    private const val FAT_MAGIC = 0xCAFEBABE.toInt()
    private const val FAT_CIGAM = 0xBEBAFECA.toInt()
    private const val FAT_MAGIC_64 = 0xCAFEBABF.toInt()
    private const val FAT_CIGAM_64 = 0xBFBAFECA.toInt()

    private const val LC_ENCRYPTION_INFO = 0x21
    private const val LC_ENCRYPTION_INFO_64 = 0x2C

    private const val CPU_TYPE_ARM = 0x0000000C
    private const val CPU_TYPE_ARM64 = 0x0100000C

    private data class InfoPlistMetadata(
        val executable: String? = null,
        val bundleId: String? = null,
        val shortVersion: String? = null,
        val buildVersion: String? = null,
        val displayName: String? = null,
        val bundleName: String? = null
    ) {
        val resolvedVersion: String?
            get() = shortVersion?.takeIf { it.isNotBlank() }
                ?: buildVersion?.takeIf { it.isNotBlank() }

        val resolvedAppName: String?
            get() = displayName?.takeIf { it.isNotBlank() }
                ?: bundleName?.takeIf { it.isNotBlank() }
    }

    private val PLIST_TARGET_KEYS = setOf(
        "CFBundleExecutable",
        "CFBundleIdentifier",
        "CFBundleShortVersionString",
        "CFBundleVersion",
        "CFBundleDisplayName",
        "CFBundleName"
    )

    private val XML_PAIR_REGEX =
        Regex("<key>\\s*([^<]+?)\\s*</key>\\s*<string>\\s*([^<]*?)\\s*</string>")

    fun inspect(ipaFile: File): IpaDrmReport {
        if (!ipaFile.exists() || !ipaFile.isFile || ipaFile.length() < 22L) {
            return IpaDrmReport(IpaDrmStatus.UNKNOWN, detail = "文件不存在或体积异常")
        }

        return try {
            ZipFile(ipaFile).use { zip ->
                inspectZip(zip)
            }
        } catch (e: Exception) {
            IpaDrmReport(IpaDrmStatus.UNKNOWN, detail = e.message ?: "无法读取压缩包")
        }
    }

    private fun inspectZip(zip: ZipFile): IpaDrmReport {
        val appPrefix = findPrimaryAppPrefix(zip)
            ?: return IpaDrmReport(IpaDrmStatus.UNKNOWN, detail = "未找到 Payload/*.app 目录")

        val metadata = readInfoPlistMetadata(zip, appPrefix)
        val mainEntry = resolveMainExecutableEntry(zip, appPrefix, metadata?.executable)
            ?: return IpaDrmReport(
                IpaDrmStatus.UNKNOWN,
                detail = "未定位到主可执行文件",
                bundleId = metadata?.bundleId,
                version = metadata?.resolvedVersion,
                appName = metadata?.resolvedAppName
            )

        val baseReport = inspectExecutableEntry(zip, mainEntry)
        return baseReport.copy(
            bundleId = metadata?.bundleId,
            version = metadata?.resolvedVersion,
            appName = metadata?.resolvedAppName
        )
    }

    private fun findPrimaryAppPrefix(zip: ZipFile): String? {
        val candidates = LinkedHashSet<String>()
        val entries = zip.entries()
        while (entries.hasMoreElements()) {
            val name = entries.nextElement().name
            if (!name.startsWith("Payload/")) continue
            val rest = name.removePrefix("Payload/")
            val slashIdx = rest.indexOf('/')
            if (slashIdx <= 0) continue
            val topDir = rest.substring(0, slashIdx)
            if (topDir.endsWith(".app", ignoreCase = false)) {
                candidates.add("Payload/$topDir/")
            }
        }
        return candidates.firstOrNull()
    }

    private fun resolveMainExecutableEntry(
        zip: ZipFile,
        appPrefix: String,
        execName: String?
    ): ZipEntry? {
        if (!execName.isNullOrBlank()) {
            val safeName = execName.trim().trimStart('/')
            if (!safeName.contains("..")) {
                val candidate = zip.getEntry("$appPrefix$safeName")
                if (candidate != null && !candidate.isDirectory) {
                    return candidate
                }
            }
        }

        // 回退：Info.plist 缺失或未命中时，扫描 .app 根目录直接子文件中体积最大的有效 Mach-O
        var bestEntry: ZipEntry? = null
        var bestSize = -1L
        val entries = zip.entries()
        while (entries.hasMoreElements()) {
            val entry = entries.nextElement()
            if (entry.isDirectory) continue
            val name = entry.name
            if (!name.startsWith(appPrefix)) continue
            val relative = name.removePrefix(appPrefix)
            if (relative.isEmpty() || relative.contains('/')) continue
            if (relative.equals("Info.plist", ignoreCase = true)) continue
            if (relative.equals("PkgInfo", ignoreCase = true)) continue
            val lower = relative.lowercase(Locale.ROOT)
            if (lower.endsWith(".plist") || lower.endsWith(".png") || lower.endsWith(".car") ||
                lower.endsWith(".nib") || lower.endsWith(".strings") || lower.endsWith(".mobileprovision")
            ) {
                continue
            }

            if (hasMachOMagic(zip, entry)) {
                val size = entry.size
                if (bestEntry == null || size > bestSize) {
                    bestEntry = entry
                    bestSize = size
                }
            }
        }
        return bestEntry
    }

    private fun readInfoPlistMetadata(zip: ZipFile, appPrefix: String): InfoPlistMetadata? {
        val plistEntry = zip.getEntry("${appPrefix}Info.plist") ?: return null
        if (plistEntry.isDirectory) return null
        return try {
            zip.getInputStream(plistEntry).use { input ->
                val bytes = readUpTo(input, MAX_INFO_PLIST_BYTES)
                if (bytes.size < 8) return null
                if (isBinaryPlistHeader(bytes)) {
                    parseBinaryPlistMetadata(bytes)
                } else {
                    parseXmlPlistMetadata(bytes)
                }
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun isBinaryPlistHeader(bytes: ByteArray): Boolean {
        return bytes.size >= 8 &&
            bytes[0] == 'b'.code.toByte() &&
            bytes[1] == 'p'.code.toByte() &&
            bytes[2] == 'l'.code.toByte() &&
            bytes[3] == 'i'.code.toByte() &&
            bytes[4] == 's'.code.toByte() &&
            bytes[5] == 't'.code.toByte() &&
            bytes[6] == '0'.code.toByte() &&
            bytes[7] == '0'.code.toByte()
    }

    private fun decodeXmlEntities(raw: String): String {
        return raw
            .replace("&amp;", "&")
            .replace("&lt;", "<")
            .replace("&gt;", ">")
            .replace("&quot;", "\"")
            .replace("&apos;", "'")
            .trim()
    }

    private fun parseXmlPlistMetadata(bytes: ByteArray): InfoPlistMetadata? {
        val text = String(bytes, Charsets.UTF_8)
        val map = HashMap<String, String>()
        for (match in XML_PAIR_REGEX.findAll(text)) {
            val key = decodeXmlEntities(match.groupValues[1])
            if (key in PLIST_TARGET_KEYS && !map.containsKey(key)) {
                val value = decodeXmlEntities(match.groupValues[2])
                if (value.isNotEmpty()) {
                    map[key] = value
                }
            }
        }
        if (map.isEmpty()) return null
        return InfoPlistMetadata(
            executable = map["CFBundleExecutable"],
            bundleId = map["CFBundleIdentifier"],
            shortVersion = map["CFBundleShortVersionString"],
            buildVersion = map["CFBundleVersion"],
            displayName = map["CFBundleDisplayName"],
            bundleName = map["CFBundleName"]
        )
    }

    /**
     * 轻量零依赖 bplist00 根字典解析器，仅提取字符串型元数据键值。
     */
    private fun parseBinaryPlistMetadata(data: ByteArray): InfoPlistMetadata? {
        if (data.size < 40 || !isBinaryPlistHeader(data)) return null
        val trailerStart = data.size - 32
        val offsetSize = data[trailerStart + 6].toInt() and 0xFF
        val objectRefSize = data[trailerStart + 7].toInt() and 0xFF
        if (offsetSize !in 1..8 || objectRefSize !in 1..8) return null

        val trailerBuf = ByteBuffer.wrap(data, trailerStart + 8, 24).order(ByteOrder.BIG_ENDIAN)
        val numObjectsLong = trailerBuf.long
        val topObjectLong = trailerBuf.long
        val offsetTableOffsetLong = trailerBuf.long

        if (numObjectsLong <= 0L || numObjectsLong > MAX_BPLIST_OBJECTS) return null
        if (topObjectLong < 0L || topObjectLong >= numObjectsLong) return null
        if (offsetTableOffsetLong < 8L || offsetTableOffsetLong >= trailerStart.toLong()) return null

        val numObjects = numObjectsLong.toInt()
        val topObject = topObjectLong.toInt()
        val offsetTableOffset = offsetTableOffsetLong.toInt()
        val offsetTableEnd = offsetTableOffset.toLong() + numObjects.toLong() * offsetSize.toLong()
        if (offsetTableEnd > trailerStart.toLong()) return null

        val offsets = IntArray(numObjects)
        for (i in 0 until numObjects) {
            val pos = offsetTableOffset + i * offsetSize
            val objOff = readUInt(data, pos, offsetSize)
            if (objOff < 8L || objOff >= offsetTableOffsetLong) return null
            offsets[i] = objOff.toInt()
        }

        val rootOffset = offsets[topObject]
        val rootMarker = data[rootOffset].toInt() and 0xFF
        if ((rootMarker and 0xF0) != 0xD0) return null

        val pair = readLength(data, rootOffset, rootMarker and 0x0F, offsetTableOffset) ?: return null
        val count = pair.first
        val contentStart = pair.second
        if (count < 0 || count > 2048) return null

        val keysStart = contentStart
        val valsStart = keysStart.toLong() + count.toLong() * objectRefSize.toLong()
        val dictEnd = valsStart + count.toLong() * objectRefSize.toLong()
        if (dictEnd > offsetTableOffset.toLong()) return null

        val map = HashMap<String, String>()
        for (i in 0 until count) {
            val keyRef = readUInt(data, keysStart + i * objectRefSize, objectRefSize).toInt()
            if (keyRef !in 0 until numObjects) continue
            val key = readBinaryPlistString(data, offsets[keyRef], offsetTableOffset) ?: continue
            if (key !in PLIST_TARGET_KEYS || map.containsKey(key)) continue

            val valRef = readUInt(data, valsStart.toInt() + i * objectRefSize, objectRefSize).toInt()
            if (valRef !in 0 until numObjects) continue
            val value = readBinaryPlistString(data, offsets[valRef], offsetTableOffset)?.trim()
            if (!value.isNullOrEmpty()) {
                map[key] = value
            }
        }

        if (map.isEmpty()) return null
        return InfoPlistMetadata(
            executable = map["CFBundleExecutable"],
            bundleId = map["CFBundleIdentifier"],
            shortVersion = map["CFBundleShortVersionString"],
            buildVersion = map["CFBundleVersion"],
            displayName = map["CFBundleDisplayName"],
            bundleName = map["CFBundleName"]
        )
    }

    private fun readBinaryPlistString(data: ByteArray, offset: Int, limit: Int): String? {
        if (offset < 8 || offset >= limit) return null
        val marker = data[offset].toInt() and 0xFF
        val type = marker and 0xF0
        val info = marker and 0x0F
        if (type != 0x50 && type != 0x60) return null

        val pair = readLength(data, offset, info, limit) ?: return null
        val charCount = pair.first
        val start = pair.second
        if (charCount < 0 || charCount > 4096) return null

        return if (type == 0x50) {
            val end = start + charCount
            if (end > limit) return null
            String(data, start, charCount, Charsets.ISO_8859_1)
        } else {
            val byteCount = charCount * 2
            val end = start + byteCount
            if (end > limit) return null
            String(data, start, byteCount, Charsets.UTF_16BE)
        }
    }

    private fun readLength(data: ByteArray, offset: Int, info: Int, limit: Int): Pair<Int, Int>? {
        if (info != 0x0F) {
            return info to (offset + 1)
        }
        if (offset + 2 > limit) return null
        val intMarker = data[offset + 1].toInt() and 0xFF
        if ((intMarker and 0xF0) != 0x10) return null
        val sizeBytes = 1 shl (intMarker and 0x0F)
        if (sizeBytes !in 1..8 || offset + 2 + sizeBytes > limit) return null
        val value = readUInt(data, offset + 2, sizeBytes)
        if (value < 0L || value > Int.MAX_VALUE.toLong()) return null
        return value.toInt() to (offset + 2 + sizeBytes)
    }

    private fun readUInt(data: ByteArray, offset: Int, byteCount: Int): Long {
        var result = 0L
        for (i in 0 until byteCount) {
            result = (result shl 8) or (data[offset + i].toLong() and 0xFFL)
        }
        return result
    }

    private fun hasMachOMagic(zip: ZipFile, entry: ZipEntry): Boolean {
        return try {
            zip.getInputStream(entry).use { input ->
                val magicBytes = readUpTo(input, 4)
                if (magicBytes.size < 4) return false
                val magicBe = ByteBuffer.wrap(magicBytes).order(ByteOrder.BIG_ENDIAN).int
                isThinMachOMagic(magicBe) || isFatMagic(magicBe)
            }
        } catch (_: Exception) {
            false
        }
    }

    private fun inspectExecutableEntry(zip: ZipFile, entry: ZipEntry): IpaDrmReport {
        val header = zip.getInputStream(entry).use { input ->
            readUpTo(input, MAX_HEADER_READ_BYTES)
        }
        if (header.size < 28) {
            return IpaDrmReport(IpaDrmStatus.UNKNOWN, entry.name, "可执行文件头部过短")
        }

        val magicBe = ByteBuffer.wrap(header, 0, 4).order(ByteOrder.BIG_ENDIAN).int
        if (isThinMachOMagic(magicBe)) {
            val slice = parseThinSlice(header)
                ?: return IpaDrmReport(IpaDrmStatus.UNKNOWN, entry.name, "单架构 Mach-O 解析失败")
            return evaluateSlices(entry.name, listOf(slice))
        }

        if (isFatMagic(magicBe)) {
            val slices = parseFatSlices(zip, entry, header, magicBe)
            if (slices.isEmpty()) {
                return IpaDrmReport(IpaDrmStatus.UNKNOWN, entry.name, "Fat 切片列表为空或解析失败")
            }
            return evaluateSlices(entry.name, slices)
        }

        return IpaDrmReport(IpaDrmStatus.UNKNOWN, entry.name, "未识别的 Mach-O 魔数")
    }

    private data class SliceInfo(
        val cpuType: Int,
        val hasEncryptionInfo: Boolean,
        val cryptId: Int
    )

    private fun evaluateSlices(entryName: String, slices: List<SliceInfo>): IpaDrmReport {
        val arm64Slices = slices.filter { it.cpuType == CPU_TYPE_ARM64 }
        if (arm64Slices.isEmpty()) {
            val has32Bit = slices.any { it.cpuType == CPU_TYPE_ARM }
            val detail = if (has32Bit) "仅包含 32 位 ARM 架构" else "不包含 ARM64 架构切片"
            return IpaDrmReport(IpaDrmStatus.UNSUPPORTED_32BIT, entryName, detail)
        }

        val encryptedArm64 = arm64Slices.firstOrNull { it.hasEncryptionInfo && it.cryptId != 0 }
        if (encryptedArm64 != null) {
            return IpaDrmReport(
                IpaDrmStatus.ENCRYPTED,
                entryName,
                "ARM64 切片检测到 cryptid=${encryptedArm64.cryptId}"
            )
        }

        return IpaDrmReport(IpaDrmStatus.DECRYPTED, entryName, "已通过 ARM64 明文校验")
    }

    private fun parseFatSlices(
        zip: ZipFile,
        entry: ZipEntry,
        fatHeader: ByteArray,
        magicBe: Int
    ): List<SliceInfo> {
        val order = if (magicBe == FAT_MAGIC || magicBe == FAT_MAGIC_64) {
            ByteOrder.BIG_ENDIAN
        } else {
            ByteOrder.LITTLE_ENDIAN
        }
        val isFat64 = magicBe == FAT_MAGIC_64 || magicBe == FAT_CIGAM_64
        val buf = ByteBuffer.wrap(fatHeader).order(order)
        val rawArchCount = buf.getInt(4)
        if (rawArchCount <= 0 || rawArchCount > MAX_FAT_ARCH_COUNT) {
            return emptyList()
        }

        val entryStructSize = if (isFat64) 32 else 20
        val tableEnd = 8 + rawArchCount * entryStructSize
        if (tableEnd > fatHeader.size) {
            return emptyList()
        }

        val results = ArrayList<SliceInfo>(rawArchCount)
        for (i in 0 until rawArchCount) {
            val base = 8 + i * entryStructSize
            val cpuType = buf.getInt(base)
            val offset: Long = if (isFat64) {
                buf.getLong(base + 8)
            } else {
                buf.getInt(base + 8).toLong() and 0xFFFFFFFFL
            }
            if (offset <= 0L) continue

            val sliceHeader = try {
                zip.getInputStream(entry).use { input ->
                    skipFully(input, offset)
                    readUpTo(input, MAX_HEADER_READ_BYTES)
                }
            } catch (_: Exception) {
                continue
            }

            val parsed = parseThinSlice(sliceHeader)
            if (parsed != null) {
                results.add(parsed)
            } else if (cpuType != 0) {
                results.add(SliceInfo(cpuType = cpuType, hasEncryptionInfo = false, cryptId = 0))
            }
        }
        return results
    }

    private fun parseThinSlice(data: ByteArray): SliceInfo? {
        if (data.size < 28) return null
        val magicBe = ByteBuffer.wrap(data, 0, 4).order(ByteOrder.BIG_ENDIAN).int
        val order: ByteOrder
        val is64: Boolean
        when (magicBe) {
            MH_MAGIC -> {
                order = ByteOrder.BIG_ENDIAN
                is64 = false
            }
            MH_CIGAM -> {
                order = ByteOrder.LITTLE_ENDIAN
                is64 = false
            }
            MH_MAGIC_64 -> {
                order = ByteOrder.BIG_ENDIAN
                is64 = true
            }
            MH_CIGAM_64 -> {
                order = ByteOrder.LITTLE_ENDIAN
                is64 = true
            }
            else -> return null
        }

        val headerSize = if (is64) 32 else 28
        if (data.size < headerSize) return null

        val buf = ByteBuffer.wrap(data).order(order)
        val cpuType = buf.getInt(4)
        val ncmds = buf.getInt(16)
        val sizeOfCmds = buf.getInt(20)

        var cmdOffset = headerSize
        val cmdEnd = if (sizeOfCmds > 0) {
            minOf(data.size, headerSize + sizeOfCmds)
        } else {
            data.size
        }

        var hasEnc = false
        var cryptId = 0
        val safeCmdCount = if (ncmds in 0..4096) ncmds else 0
        for (i in 0 until safeCmdCount) {
            if (cmdOffset + 8 > cmdEnd) break
            val cmd = buf.getInt(cmdOffset)
            val cmdSize = buf.getInt(cmdOffset + 4)
            if (cmdSize < 8 || cmdOffset + cmdSize > cmdEnd) break

            if ((cmd == LC_ENCRYPTION_INFO && cmdSize >= 20) ||
                (cmd == LC_ENCRYPTION_INFO_64 && cmdSize >= 24)
            ) {
                hasEnc = true
                val currentCryptId = buf.getInt(cmdOffset + 16)
                if (currentCryptId != 0) {
                    cryptId = currentCryptId
                }
            }
            cmdOffset += cmdSize
        }

        return SliceInfo(cpuType = cpuType, hasEncryptionInfo = hasEnc, cryptId = cryptId)
    }

    private fun isThinMachOMagic(magicBe: Int): Boolean {
        return magicBe == MH_MAGIC || magicBe == MH_CIGAM ||
            magicBe == MH_MAGIC_64 || magicBe == MH_CIGAM_64
    }

    private fun isFatMagic(magicBe: Int): Boolean {
        return magicBe == FAT_MAGIC || magicBe == FAT_CIGAM ||
            magicBe == FAT_MAGIC_64 || magicBe == FAT_CIGAM_64
    }

    private fun readUpTo(input: InputStream, maxBytes: Int): ByteArray {
        val out = ByteArrayOutputStream(minOf(maxBytes, 8192))
        val buffer = ByteArray(8192)
        var remaining = maxBytes
        while (remaining > 0) {
            val toRead = minOf(buffer.size, remaining)
            val read = input.read(buffer, 0, toRead)
            if (read == -1) break
            out.write(buffer, 0, read)
            remaining -= read
        }
        return out.toByteArray()
    }

    private fun skipFully(input: InputStream, bytesToSkip: Long) {
        var remaining = bytesToSkip
        val discard = ByteArray(8192)
        while (remaining > 0L) {
            val skipped = input.skip(remaining)
            if (skipped > 0L) {
                remaining -= skipped
            } else {
                val read = input.read(discard, 0, minOf(discard.size.toLong(), remaining).toInt())
                if (read == -1) {
                    throw EOFException("流提前结束，无法跳转至 Fat 切片偏移量 $bytesToSkip")
                }
                remaining -= read
            }
        }
    }
}
