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
    val detail: String? = null
)

/**
 * 流式检测 .ipa/.tipa 中主 Mach-O 可执行文件的 FairPlay 加密状态（cryptid）与 ARM64 架构支持。
 * 仅通过 ZipFile 读取少量头部字节，不解压整个压缩包到磁盘。
 */
object IpaDrmInspector {

    private const val MAX_INFO_PLIST_BYTES = 512 * 1024
    private const val MAX_HEADER_READ_BYTES = 128 * 1024
    private const val MAX_FAT_ARCH_COUNT = 16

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

    private val PLIST_EXEC_REGEX =
        Regex("<key>\\s*CFBundleExecutable\\s*</key>\\s*<string>\\s*([^<]+?)\\s*</string>")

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

        val mainEntry = resolveMainExecutableEntry(zip, appPrefix)
            ?: return IpaDrmReport(IpaDrmStatus.UNKNOWN, detail = "未定位到主可执行文件")

        return inspectExecutableEntry(zip, mainEntry)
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

    private fun resolveMainExecutableEntry(zip: ZipFile, appPrefix: String): ZipEntry? {
        val plistEntry = zip.getEntry("${appPrefix}Info.plist")
        if (plistEntry != null && !plistEntry.isDirectory) {
            val execName = readExecutableNameFromPlist(zip, plistEntry)
            if (!execName.isNullOrBlank()) {
                val safeName = execName.trim().trimStart('/')
                if (!safeName.contains("..")) {
                    val candidate = zip.getEntry("$appPrefix$safeName")
                    if (candidate != null && !candidate.isDirectory) {
                        return candidate
                    }
                }
            }
        }

        // 回退：Info.plist 为二进制 bplist00 或缺失时，扫描 .app 根目录直接子文件中体积最大的有效 Mach-O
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

    private fun readExecutableNameFromPlist(zip: ZipFile, plistEntry: ZipEntry): String? {
        return try {
            zip.getInputStream(plistEntry).use { input ->
                val bytes = readUpTo(input, MAX_INFO_PLIST_BYTES)
                if (bytes.size < 8) return null
                // 二进制 plist（bplist00）不做完整解码，交给回退魔数扫描
                if (bytes[0] == 'b'.code.toByte() &&
                    bytes[1] == 'p'.code.toByte() &&
                    bytes[2] == 'l'.code.toByte() &&
                    bytes[3] == 'i'.code.toByte() &&
                    bytes[4] == 's'.code.toByte() &&
                    bytes[5] == 't'.code.toByte()
                ) {
                    return null
                }
                val text = String(bytes, Charsets.UTF_8)
                PLIST_EXEC_REGEX.find(text)?.groupValues?.getOrNull(1)?.trim()
            }
        } catch (_: Exception) {
            null
        }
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
