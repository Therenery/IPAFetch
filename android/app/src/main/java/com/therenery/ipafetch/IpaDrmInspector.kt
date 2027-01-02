package com.therenery.ipafetch

import android.util.Xml
import org.w3c.dom.Element
import org.w3c.dom.Node
import org.xml.sax.EntityResolver
import org.xml.sax.InputSource
import org.xmlpull.v1.XmlPullParser
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.EOFException
import java.io.File
import java.io.InputStream
import java.io.StringReader
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Locale
import java.util.zip.ZipEntry
import java.util.zip.ZipFile
import javax.xml.XMLConstants
import javax.xml.parsers.DocumentBuilderFactory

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
    private const val MAX_FAT_SLICE_OFFSET = 512L * 1024L * 1024L
    private const val MAX_ZIP_ENTRIES = 100_000
    private const val MAX_LOAD_COMMANDS = 4096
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
        var count = 0
        while (entries.hasMoreElements() && count < MAX_ZIP_ENTRIES) {
            count += 1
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
        var count = 0
        while (entries.hasMoreElements() && count < MAX_ZIP_ENTRIES) {
            count += 1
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

    private fun parseXmlPlistMetadata(bytes: ByteArray): InfoPlistMetadata? {
        val map = try {
            parseXmlPlistWithPullParser(bytes)
        } catch (_: RuntimeException) {
            // Android JVM 单元测试环境下 android.util.Xml 未实现时回退至安全 DOM 解析
            parseXmlPlistWithDom(bytes)
        } catch (_: LinkageError) {
            parseXmlPlistWithDom(bytes)
        } catch (_: Exception) {
            return null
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

    private fun parseXmlPlistWithPullParser(bytes: ByteArray): HashMap<String, String> {
        val parser = Xml.newPullParser()
        val map = HashMap<String, String>()
        parser.setFeature(XmlPullParser.FEATURE_PROCESS_NAMESPACES, false)
        parser.setInput(ByteArrayInputStream(bytes), "UTF-8")

        var dictDepth = 0
        var pendingKey: String? = null
        var event = parser.eventType
        while (event != XmlPullParser.END_DOCUMENT) {
            when (event) {
                XmlPullParser.START_TAG -> {
                    val tag = parser.name
                    if (tag == "dict") {
                        dictDepth += 1
                        if (dictDepth > 1) {
                            pendingKey = null
                        }
                    } else if (dictDepth == 1 && tag == "key") {
                        val keyText = parser.nextText().trim()
                        pendingKey = if (keyText in PLIST_TARGET_KEYS) keyText else null
                    } else if (dictDepth == 1 && tag == "string") {
                        val valueText = parser.nextText().trim()
                        val key = pendingKey
                        if (key != null && !map.containsKey(key) && valueText.isNotEmpty()) {
                            map[key] = valueText
                        }
                        pendingKey = null
                    } else if (dictDepth == 1) {
                        pendingKey = null
                    }
                }
                XmlPullParser.END_TAG -> {
                    if (parser.name == "dict" && dictDepth > 0) {
                        dictDepth -= 1
                        pendingKey = null
                    }
                }
            }
            event = parser.next()
        }
        return map
    }

    private fun parseXmlPlistWithDom(bytes: ByteArray): HashMap<String, String> {
        val map = HashMap<String, String>()
        val factory = DocumentBuilderFactory.newInstance().apply {
            isNamespaceAware = false
            isValidating = false
            isExpandEntityReferences = false
            try {
                setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true)
                setFeature("http://apache.org/xml/features/disallow-doctype-decl", false)
                setFeature("http://xml.org/sax/features/external-general-entities", false)
                setFeature("http://xml.org/sax/features/external-parameter-entities", false)
                setFeature("http://apache.org/xml/features/nonvalidating/load-external-dtd", false)
            } catch (_: Exception) {
                // 忽略部分实现不支持的特性开关
            }
        }
        val builder = factory.newDocumentBuilder().apply {
            setEntityResolver(EntityResolver { _, _ -> InputSource(StringReader("")) })
        }
        val doc = builder.parse(ByteArrayInputStream(bytes))
        val root = doc.documentElement ?: return map
        var rootDict: Element? = null
        if (root.tagName == "dict") {
            rootDict = root
        } else {
            val topChildren = root.childNodes
            for (i in 0 until topChildren.length) {
                val node = topChildren.item(i)
                if (node.nodeType == Node.ELEMENT_NODE && (node as Element).tagName == "dict") {
                    rootDict = node
                    break
                }
            }
        }
        val dict = rootDict ?: return map
        var pendingKey: String? = null
        val children = dict.childNodes
        for (i in 0 until children.length) {
            val node = children.item(i)
            if (node.nodeType != Node.ELEMENT_NODE) continue
            val elem = node as Element
            when (elem.tagName) {
                "key" -> {
                    val keyText = elem.textContent?.trim().orEmpty()
                    pendingKey = if (keyText in PLIST_TARGET_KEYS) keyText else null
                }
                "string" -> {
                    val valueText = elem.textContent?.trim().orEmpty()
                    val key = pendingKey
                    if (key != null && !map.containsKey(key) && valueText.isNotEmpty()) {
                        map[key] = valueText
                    }
                    pendingKey = null
                }
                else -> {
                    pendingKey = null
                }
            }
        }
        return map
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
        val cryptId: Int,
        val isUnparsed: Boolean = false
    )

    private fun evaluateSlices(entryName: String, slices: List<SliceInfo>): IpaDrmReport {
        val encryptedArm64 = slices.firstOrNull {
            !it.isUnparsed && it.cpuType == CPU_TYPE_ARM64 && it.hasEncryptionInfo && it.cryptId != 0
        }
        if (encryptedArm64 != null) {
            return IpaDrmReport(
                IpaDrmStatus.ENCRYPTED,
                entryName,
                "ARM64 切片检测到 cryptid=${encryptedArm64.cryptId}"
            )
        }

        val hasUnparsedArm64OrUnknown = slices.any {
            it.isUnparsed && (it.cpuType == CPU_TYPE_ARM64 || it.cpuType == 0)
        }
        if (hasUnparsedArm64OrUnknown) {
            return IpaDrmReport(IpaDrmStatus.UNKNOWN, entryName, "ARM64 切片解析失败或偏移越界")
        }

        val arm64Slices = slices.filter { !it.isUnparsed && it.cpuType == CPU_TYPE_ARM64 }
        if (arm64Slices.isEmpty()) {
            if (slices.any { it.isUnparsed }) {
                return IpaDrmReport(IpaDrmStatus.UNKNOWN, entryName, "部分架构切片解析失败")
            }
            val has32Bit = slices.any { it.cpuType == CPU_TYPE_ARM }
            val detail = if (has32Bit) "仅包含 32 位 ARM 架构" else "不包含 ARM64 架构切片"
            return IpaDrmReport(IpaDrmStatus.UNSUPPORTED_32BIT, entryName, detail)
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

        val entrySize = entry.size
        val results = ArrayList<SliceInfo>(rawArchCount)
        for (i in 0 until rawArchCount) {
            val base = 8 + i * entryStructSize
            val cpuType = buf.getInt(base)
            val offset: Long = if (isFat64) {
                buf.getLong(base + 8)
            } else {
                buf.getInt(base + 8).toLong() and 0xFFFFFFFFL
            }
            val offsetValid = offset > 0L &&
                offset <= MAX_FAT_SLICE_OFFSET &&
                (entrySize < 0L || offset < entrySize)
            if (!offsetValid) {
                results.add(SliceInfo(cpuType = cpuType, hasEncryptionInfo = false, cryptId = 0, isUnparsed = true))
                continue
            }

            val sliceHeader = try {
                zip.getInputStream(entry).use { input ->
                    skipFully(input, offset)
                    readUpTo(input, MAX_HEADER_READ_BYTES)
                }
            } catch (_: Exception) {
                results.add(SliceInfo(cpuType = cpuType, hasEncryptionInfo = false, cryptId = 0, isUnparsed = true))
                continue
            }

            val parsed = parseThinSlice(sliceHeader)
            if (parsed != null) {
                results.add(parsed)
            } else {
                results.add(SliceInfo(cpuType = cpuType, hasEncryptionInfo = false, cryptId = 0, isUnparsed = true))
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
        if (ncmds !in 0..MAX_LOAD_COMMANDS || sizeOfCmds < 0) {
            return null
        }

        var cmdOffset = headerSize.toLong()
        val declaredCmdEnd = headerSize.toLong() + sizeOfCmds.toLong()
        val cmdEnd = if (sizeOfCmds > 0) {
            minOf(data.size.toLong(), declaredCmdEnd)
        } else {
            data.size.toLong()
        }

        var hasEnc = false
        var cryptId = 0
        for (i in 0 until ncmds) {
            if (cmdOffset + 8L > cmdEnd) {
                return if (hasEnc && cryptId != 0) SliceInfo(cpuType, true, cryptId) else null
            }
            val cmd = buf.getInt(cmdOffset.toInt())
            val cmdSize = buf.getInt((cmdOffset + 4L).toInt()).toLong() and 0xFFFFFFFFL
            if (cmdSize < 8L || cmdOffset + cmdSize > cmdEnd) {
                return if (hasEnc && cryptId != 0) SliceInfo(cpuType, true, cryptId) else null
            }

            if ((cmd == LC_ENCRYPTION_INFO && cmdSize >= 20L) ||
                (cmd == LC_ENCRYPTION_INFO_64 && cmdSize >= 24L)
            ) {
                hasEnc = true
                val currentCryptId = buf.getInt((cmdOffset + 16L).toInt())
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
