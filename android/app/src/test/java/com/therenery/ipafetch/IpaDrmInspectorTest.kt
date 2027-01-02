package com.therenery.ipafetch

import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

class IpaDrmInspectorTest {

    private companion object {
        const val MH_MAGIC_64 = 0xFEEDFACF.toInt()
        const val MH_MAGIC = 0xFEEDFACE.toInt()
        const val FAT_MAGIC = 0xCAFEBABE.toInt()
        const val CPU_TYPE_ARM = 0x0000000C
        const val CPU_TYPE_ARM64 = 0x0100000C
        const val LC_ENCRYPTION_INFO = 0x21
        const val LC_ENCRYPTION_INFO_64 = 0x2C
    }

    private fun buildThinMachO64(cpuType: Int, cryptId: Int?): ByteArray {
        val cmdBytes = if (cryptId != null) 24 else 0
        val out = ByteBuffer.allocate(32 + cmdBytes).order(ByteOrder.LITTLE_ENDIAN)
        out.putInt(MH_MAGIC_64)
        out.putInt(cpuType)
        out.putInt(0) // cpusubtype
        out.putInt(2) // MH_EXECUTE
        out.putInt(if (cryptId != null) 1 else 0) // ncmds
        out.putInt(cmdBytes) // sizeofcmds
        out.putInt(0) // flags
        out.putInt(0) // reserved
        if (cryptId != null) {
            out.putInt(LC_ENCRYPTION_INFO_64)
            out.putInt(24)
            out.putInt(0x4000) // cryptoff
            out.putInt(0x8000) // cryptsize
            out.putInt(cryptId)
            out.putInt(0) // pad
        }
        return out.array()
    }

    private fun buildThinMachO32(cpuType: Int, cryptId: Int?): ByteArray {
        val cmdBytes = if (cryptId != null) 20 else 0
        val out = ByteBuffer.allocate(28 + cmdBytes).order(ByteOrder.LITTLE_ENDIAN)
        out.putInt(MH_MAGIC)
        out.putInt(cpuType)
        out.putInt(9) // ARMv7 cpusubtype
        out.putInt(2) // MH_EXECUTE
        out.putInt(if (cryptId != null) 1 else 0) // ncmds
        out.putInt(cmdBytes) // sizeofcmds
        out.putInt(0) // flags
        if (cryptId != null) {
            out.putInt(LC_ENCRYPTION_INFO)
            out.putInt(20)
            out.putInt(0x1000) // cryptoff
            out.putInt(0x4000) // cryptsize
            out.putInt(cryptId)
        }
        return out.array()
    }

    private fun buildFatBinary(slices: List<Pair<Int, ByteArray>>): ByteArray {
        val headerSize = 8 + slices.size * 20
        val header = ByteBuffer.allocate(headerSize).order(ByteOrder.BIG_ENDIAN)
        header.putInt(FAT_MAGIC)
        header.putInt(slices.size)

        val body = ByteArrayOutputStream()
        var currentOffset = headerSize
        for ((cpuType, bytes) in slices) {
            header.putInt(cpuType)
            header.putInt(0) // cpusubtype
            header.putInt(currentOffset)
            header.putInt(bytes.size)
            header.putInt(0) // align
            body.write(bytes)
            currentOffset += bytes.size
        }

        val result = ByteArrayOutputStream()
        result.write(header.array())
        result.write(body.toByteArray())
        return result.toByteArray()
    }

    private fun writeTempIpa(entries: Map<String, ByteArray>): File {
        val file = File.createTempFile("ipafetch-drm-test-", ".ipa")
        file.deleteOnExit()
        ZipOutputStream(FileOutputStream(file)).use { zos ->
            for ((name, content) in entries) {
                zos.putNextEntry(ZipEntry(name))
                zos.write(content)
                zos.closeEntry()
            }
        }
        return file
    }

    private fun xmlPlist(execName: String): ByteArray {
        return """
            <?xml version="1.0" encoding="UTF-8"?>
            <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
            <plist version="1.0"><dict>
              <key>CFBundleExecutable</key>
              <string>$execName</string>
            </dict></plist>
        """.trimIndent().toByteArray(Charsets.UTF_8)
    }

    @Test
    fun decryptedArm64Passes() {
        val ipa = writeTempIpa(
            mapOf(
                "Payload/Demo.app/Info.plist" to xmlPlist("Demo"),
                "Payload/Demo.app/Demo" to buildThinMachO64(CPU_TYPE_ARM64, 0)
            )
        )
        try {
            val report = IpaDrmInspector.inspect(ipa)
            assertEquals(IpaDrmStatus.DECRYPTED, report.status)
            assertEquals("Payload/Demo.app/Demo", report.executableEntry)
        } finally {
            ipa.delete()
        }
    }

    @Test
    fun encryptedArm64IsBlocked() {
        val ipa = writeTempIpa(
            mapOf(
                "Payload/Demo.app/Info.plist" to xmlPlist("Demo"),
                "Payload/Demo.app/Demo" to buildThinMachO64(CPU_TYPE_ARM64, 1)
            )
        )
        try {
            val report = IpaDrmInspector.inspect(ipa)
            assertEquals(IpaDrmStatus.ENCRYPTED, report.status)
        } finally {
            ipa.delete()
        }
    }

    @Test
    fun fatWithEncryptedArm64AndBinaryPlistIsBlocked() {
        val armv7 = buildThinMachO32(CPU_TYPE_ARM, 0)
        val arm64Encrypted = buildThinMachO64(CPU_TYPE_ARM64, 1)
        val fat = buildFatBinary(
            listOf(
                CPU_TYPE_ARM to armv7,
                CPU_TYPE_ARM64 to arm64Encrypted
            )
        )
        val binaryPlist = "bplist00dummy".toByteArray(Charsets.UTF_8)
        val ipa = writeTempIpa(
            mapOf(
                "Payload/FatApp.app/Info.plist" to binaryPlist,
                "Payload/FatApp.app/FatApp" to fat,
                "Payload/FatApp.app/Other.png" to ByteArray(256)
            )
        )
        try {
            val report = IpaDrmInspector.inspect(ipa)
            assertEquals(IpaDrmStatus.ENCRYPTED, report.status)
            assertEquals("Payload/FatApp.app/FatApp", report.executableEntry)
        } finally {
            ipa.delete()
        }
    }

    @Test
    fun arm32OnlyIsRejectedAsUnsupported() {
        val ipa = writeTempIpa(
            mapOf(
                "Payload/OldApp.app/Info.plist" to xmlPlist("OldApp"),
                "Payload/OldApp.app/OldApp" to buildThinMachO32(CPU_TYPE_ARM, 0)
            )
        )
        try {
            val report = IpaDrmInspector.inspect(ipa)
            assertEquals(IpaDrmStatus.UNSUPPORTED_32BIT, report.status)
        } finally {
            ipa.delete()
        }
    }

    private fun buildBinaryPlist(entries: List<Pair<String, String>>): ByteArray {
        // Object layout: 0 = root dict, followed by keys and values (ASCII or UTF-16BE strings)
        val objects = ArrayList<ByteArray>()
        val keyRefs = ArrayList<Int>()
        val valRefs = ArrayList<Int>()

        fun encodeString(text: String): ByteArray {
            val isAscii = text.all { it.code in 0..127 }
            val body = if (isAscii) {
                text.toByteArray(Charsets.ISO_8859_1)
            } else {
                text.toByteArray(Charsets.UTF_16BE)
            }
            val charCount = text.length
            val typeNibble = if (isAscii) 0x50 else 0x60
            val out = ByteArrayOutputStream()
            if (charCount < 15) {
                out.write(typeNibble or charCount)
            } else {
                out.write(typeNibble or 0x0F)
                out.write(0x10) // 1-byte unsigned length
                out.write(charCount)
            }
            out.write(body)
            return out.toByteArray()
        }

        // Placeholder for root dict at index 0
        objects.add(ByteArray(0))
        for ((k, v) in entries) {
            keyRefs.add(objects.size)
            objects.add(encodeString(k))
            valRefs.add(objects.size)
            objects.add(encodeString(v))
        }

        val dictOut = ByteArrayOutputStream()
        dictOut.write(0xD0 or entries.size)
        for (kr in keyRefs) dictOut.write(kr)
        for (vr in valRefs) dictOut.write(vr)
        objects[0] = dictOut.toByteArray()

        val payload = ByteArrayOutputStream()
        payload.write("bplist00".toByteArray(Charsets.ISO_8859_1))
        val offsets = IntArray(objects.size)
        for (i in objects.indices) {
            offsets[i] = payload.size()
            payload.write(objects[i])
        }

        val offsetTableOffset = payload.size()
        val offsetSize = 2 // uint16 big endian
        for (off in offsets) {
            payload.write((off shr 8) and 0xFF)
            payload.write(off and 0xFF)
        }

        // 32-byte trailer
        val trailer = ByteBuffer.allocate(32).order(ByteOrder.BIG_ENDIAN)
        trailer.put(ByteArray(6)) // unused
        trailer.put(offsetSize.toByte())
        trailer.put(1.toByte()) // objectRefSize = 1 byte
        trailer.putLong(objects.size.toLong())
        trailer.putLong(0L) // topObject index
        trailer.putLong(offsetTableOffset.toLong())
        payload.write(trailer.array())
        return payload.toByteArray()
    }

    @Test
    fun xmlPlistExtractsMetadataAndVersion() {
        val plist = """
            <?xml version="1.0" encoding="UTF-8"?>
            <plist version="1.0"><dict>
              <key>CFBundleExecutable</key><string>SampleApp</string>
              <key>CFBundleIdentifier</key><string>com.example.sample</string>
              <key>CFBundleShortVersionString</key><string>2.4.1</string>
              <key>CFBundleVersion</key><string>241</string>
              <key>CFBundleDisplayName</key><string>Sample 中文</string>
            </dict></plist>
        """.trimIndent().toByteArray(Charsets.UTF_8)
        val ipa = writeTempIpa(
            mapOf(
                "Payload/SampleApp.app/Info.plist" to plist,
                "Payload/SampleApp.app/SampleApp" to buildThinMachO64(CPU_TYPE_ARM64, 0)
            )
        )
        try {
            val report = IpaDrmInspector.inspect(ipa)
            assertEquals(IpaDrmStatus.DECRYPTED, report.status)
            assertEquals("com.example.sample", report.bundleId)
            assertEquals("2.4.1", report.version)
            assertEquals("Sample 中文", report.appName)
            assertEquals("Payload/SampleApp.app/SampleApp", report.executableEntry)
        } finally {
            ipa.delete()
        }
    }

    @Test
    fun binaryPlist00ExtractsMetadataAndExecutable() {
        val bplist = buildBinaryPlist(
            listOf(
                "CFBundleExecutable" to "RealMainBin",
                "CFBundleIdentifier" to "com.demo.bplistapp",
                "CFBundleShortVersionString" to "3.1.0-beta.2",
                "CFBundleDisplayName" to "测试应用"
            )
        )
        val ipa = writeTempIpa(
            mapOf(
                "Payload/BplistApp.app/Info.plist" to bplist,
                "Payload/BplistApp.app/RealMainBin" to buildThinMachO64(CPU_TYPE_ARM64, 0),
                "Payload/BplistApp.app/OtherLargerFake" to ByteArray(512)
            )
        )
        try {
            val report = IpaDrmInspector.inspect(ipa)
            assertEquals(IpaDrmStatus.DECRYPTED, report.status)
            assertEquals("Payload/BplistApp.app/RealMainBin", report.executableEntry)
            assertEquals("com.demo.bplistapp", report.bundleId)
            assertEquals("3.1.0-beta.2", report.version)
            assertEquals("测试应用", report.appName)
        } finally {
            ipa.delete()
        }
    }

    @Test
    fun corruptedArchiveFallsBackToUnknown() {
        val file = File.createTempFile("ipafetch-corrupt-", ".ipa")
        file.deleteOnExit()
        try {
            file.writeBytes("not a valid zip archive at all".toByteArray(Charsets.UTF_8))
            val report = IpaDrmInspector.inspect(file)
            assertEquals(IpaDrmStatus.UNKNOWN, report.status)
        } finally {
            file.delete()
        }
    }

    @Test
    fun fatWithCorruptedArm64SliceReturnsUnknown() {
        val armv7 = buildThinMachO32(CPU_TYPE_ARM, 0)
        val corruptedArm64 = ByteArray(64) { 0x41 } // non-Mach-O garbage bytes
        val fat = buildFatBinary(
            listOf(
                CPU_TYPE_ARM to armv7,
                CPU_TYPE_ARM64 to corruptedArm64
            )
        )
        val ipa = writeTempIpa(
            mapOf(
                "Payload/BadFat.app/Info.plist" to xmlPlist("BadFat"),
                "Payload/BadFat.app/BadFat" to fat
            )
        )
        try {
            val report = IpaDrmInspector.inspect(ipa)
            assertEquals(IpaDrmStatus.UNKNOWN, report.status)
        } finally {
            ipa.delete()
        }
    }

    @Test
    fun fatWithOutOfBoundsOffsetReturnsUnknown() {
        val header = ByteBuffer.allocate(8 + 20).order(ByteOrder.BIG_ENDIAN)
        header.putInt(FAT_MAGIC)
        header.putInt(1)
        header.putInt(CPU_TYPE_ARM64)
        header.putInt(0) // cpusubtype
        header.putInt(0x7FFF0000) // offset far beyond file size and cap
        header.putInt(64)
        header.putInt(0) // align
        val ipa = writeTempIpa(
            mapOf(
                "Payload/OobFat.app/Info.plist" to xmlPlist("OobFat"),
                "Payload/OobFat.app/OobFat" to header.array()
            )
        )
        try {
            val report = IpaDrmInspector.inspect(ipa)
            assertEquals(IpaDrmStatus.UNKNOWN, report.status)
        } finally {
            ipa.delete()
        }
    }

    @Test
    fun excessiveNcmdsReturnsUnknown() {
        val out = ByteBuffer.allocate(32).order(ByteOrder.LITTLE_ENDIAN)
        out.putInt(MH_MAGIC_64)
        out.putInt(CPU_TYPE_ARM64)
        out.putInt(0) // cpusubtype
        out.putInt(2) // MH_EXECUTE
        out.putInt(5000) // exceeds MAX_LOAD_COMMANDS (4096)
        out.putInt(0) // sizeofcmds
        out.putInt(0) // flags
        out.putInt(0) // reserved
        val ipa = writeTempIpa(
            mapOf(
                "Payload/ManyCmds.app/Info.plist" to xmlPlist("ManyCmds"),
                "Payload/ManyCmds.app/ManyCmds" to out.array()
            )
        )
        try {
            val report = IpaDrmInspector.inspect(ipa)
            assertEquals(IpaDrmStatus.UNKNOWN, report.status)
        } finally {
            ipa.delete()
        }
    }

    @Test
    fun xmlPlistIgnoresNestedDictDuplicateKeys() {
        val nestedPlist = """
            <?xml version="1.0" encoding="UTF-8"?>
            <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
            <plist version="1.0"><dict>
              <key>NestedSection</key>
              <dict>
                <key>CFBundleExecutable</key><string>FakeBin</string>
                <key>CFBundleIdentifier</key><string>com.evil.nested</string>
                <key>CFBundleShortVersionString</key><string>0.0.1</string>
                <key>CFBundleDisplayName</key><string>NestedName</string>
              </dict>
              <key>CFBundleExecutable</key><string>RealBin</string>
              <key>CFBundleIdentifier</key><string>com.real.root</string>
              <key>CFBundleShortVersionString</key><string>1.2.3</string>
              <key>CFBundleDisplayName</key><string>RealName</string>
            </dict></plist>
        """.trimIndent().toByteArray(Charsets.UTF_8)
        val ipa = writeTempIpa(
            mapOf(
                "Payload/NestedApp.app/Info.plist" to nestedPlist,
                "Payload/NestedApp.app/RealBin" to buildThinMachO64(CPU_TYPE_ARM64, 0),
                "Payload/NestedApp.app/FakeBin" to buildThinMachO64(CPU_TYPE_ARM64, 1)
            )
        )
        try {
            val report = IpaDrmInspector.inspect(ipa)
            assertEquals(IpaDrmStatus.DECRYPTED, report.status)
            assertEquals("Payload/NestedApp.app/RealBin", report.executableEntry)
            assertEquals("com.real.root", report.bundleId)
            assertEquals("1.2.3", report.version)
            assertEquals("RealName", report.appName)
        } finally {
            ipa.delete()
        }
    }
}
