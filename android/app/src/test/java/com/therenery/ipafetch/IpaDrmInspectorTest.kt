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
}
