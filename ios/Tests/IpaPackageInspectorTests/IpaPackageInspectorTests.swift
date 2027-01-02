import Foundation
import XCTest
import zlib
@testable import IpaPackageInspectorCore

final class IpaPackageInspectorTests: XCTestCase {

    private let mhMagic64: UInt32 = 0xFEEDFACF
    private let mhMagic32: UInt32 = 0xFEEDFACE
    private let fatMagic: UInt32 = 0xCAFEBABE
    private let cpuTypeARM: UInt32 = 0x0000000C
    private let cpuTypeARM64: UInt32 = 0x0100000C
    private let lcEncryptionInfo: UInt32 = 0x21
    private let lcEncryptionInfo64: UInt32 = 0x2C

    // MARK: - Helpers

    private func appendUInt16LE(_ data: inout Data, _ value: UInt16) {
        var v = value.littleEndian
        withUnsafeBytes(of: &v) { data.append(contentsOf: $0) }
    }

    private func appendUInt32LE(_ data: inout Data, _ value: UInt32) {
        var v = value.littleEndian
        withUnsafeBytes(of: &v) { data.append(contentsOf: $0) }
    }

    private func appendUInt32BE(_ data: inout Data, _ value: UInt32) {
        var v = value.bigEndian
        withUnsafeBytes(of: &v) { data.append(contentsOf: $0) }
    }

    private func buildThinMachO64(cpuType: UInt32, cryptId: UInt32?) -> Data {
        let cmdBytes: UInt32 = cryptId != nil ? 24 : 0
        var out = Data()
        appendUInt32LE(&out, mhMagic64)
        appendUInt32LE(&out, cpuType)
        appendUInt32LE(&out, 0) // cpusubtype
        appendUInt32LE(&out, 2) // MH_EXECUTE
        appendUInt32LE(&out, cryptId != nil ? 1 : 0) // ncmds
        appendUInt32LE(&out, cmdBytes) // sizeofcmds
        appendUInt32LE(&out, 0) // flags
        appendUInt32LE(&out, 0) // reserved
        if let cryptId {
            appendUInt32LE(&out, lcEncryptionInfo64)
            appendUInt32LE(&out, 24)
            appendUInt32LE(&out, 0x4000) // cryptoff
            appendUInt32LE(&out, 0x8000) // cryptsize
            appendUInt32LE(&out, cryptId)
            appendUInt32LE(&out, 0) // pad
        }
        return out
    }

    private func buildThinMachO32(cpuType: UInt32, cryptId: UInt32?) -> Data {
        let cmdBytes: UInt32 = cryptId != nil ? 20 : 0
        var out = Data()
        appendUInt32LE(&out, mhMagic32)
        appendUInt32LE(&out, cpuType)
        appendUInt32LE(&out, 9) // ARMv7 cpusubtype
        appendUInt32LE(&out, 2) // MH_EXECUTE
        appendUInt32LE(&out, cryptId != nil ? 1 : 0) // ncmds
        appendUInt32LE(&out, cmdBytes) // sizeofcmds
        appendUInt32LE(&out, 0) // flags
        if let cryptId {
            appendUInt32LE(&out, lcEncryptionInfo)
            appendUInt32LE(&out, 20)
            appendUInt32LE(&out, 0x1000) // cryptoff
            appendUInt32LE(&out, 0x4000) // cryptsize
            appendUInt32LE(&out, cryptId)
        }
        return out
    }

    private func buildFatBinary(slices: [(cpuType: UInt32, bytes: Data)]) -> Data {
        let headerSize = UInt32(8 + slices.count * 20)
        var header = Data()
        appendUInt32BE(&header, fatMagic)
        appendUInt32BE(&header, UInt32(slices.count))

        var body = Data()
        var currentOffset = headerSize
        for slice in slices {
            appendUInt32BE(&header, slice.cpuType)
            appendUInt32BE(&header, 0) // cpusubtype
            appendUInt32BE(&header, currentOffset)
            appendUInt32BE(&header, UInt32(slice.bytes.count))
            appendUInt32BE(&header, 0) // align
            body.append(slice.bytes)
            currentOffset += UInt32(slice.bytes.count)
        }

        header.append(body)
        return header
    }

    private func computeCRC32(_ data: Data) -> UInt32 {
        let initial = zlib.crc32(0, nil, 0)
        return data.withUnsafeBytes { raw -> UInt32 in
            let ptr = raw.bindMemory(to: Bytef.self).baseAddress
            return UInt32(zlib.crc32(initial, ptr, uInt(data.count)))
        }
    }

    private func rawDeflate(_ data: Data) throws -> Data {
        if data.isEmpty {
            return Data()
        }
        var stream = z_stream()
        let initStatus = deflateInit2_(
            &stream,
            Z_DEFAULT_COMPRESSION,
            Z_DEFLATED,
            -15,
            8,
            Z_DEFAULT_STRATEGY,
            ZLIB_VERSION,
            Int32(MemoryLayout<z_stream>.size)
        )
        guard initStatus == Z_OK else {
            throw NSError(domain: "IpaPackageInspectorTests", code: Int(initStatus))
        }
        defer { deflateEnd(&stream) }

        var output = Data()
        let chunkSize = 16 * 1024
        var scratch = [UInt8](repeating: 0, count: chunkSize)

        try data.withUnsafeBytes { rawIn in
            stream.avail_in = uInt(data.count)
            stream.next_in = UnsafeMutablePointer<Bytef>(mutating: rawIn.bindMemory(to: Bytef.self).baseAddress)

            repeat {
                let status: Int32 = scratch.withUnsafeMutableBytes { rawOut in
                    stream.avail_out = uInt(chunkSize)
                    stream.next_out = rawOut.bindMemory(to: Bytef.self).baseAddress
                    let code = deflate(&stream, Z_FINISH)
                    let produced = chunkSize - Int(stream.avail_out)
                    if produced > 0 {
                        output.append(contentsOf: rawOut.prefix(produced))
                    }
                    return code
                }
                if status == Z_STREAM_END {
                    break
                }
                if status != Z_OK {
                    throw NSError(domain: "IpaPackageInspectorTests", code: Int(status))
                }
            } while true
        }
        return output
    }

    private func writeTempIpa(entries: [(name: String, content: Data, deflate: Bool)]) throws -> URL {
        var zip = Data()
        var centralDir = Data()

        for entry in entries {
            let nameData = Data(entry.name.utf8)
            let rawData = entry.content
            let crc = computeCRC32(rawData)
            let useDeflate = entry.deflate && !rawData.isEmpty
            let method: UInt16 = useDeflate ? 8 : 0
            let payload = useDeflate ? try rawDeflate(rawData) : rawData
            let localOffset = UInt32(zip.count)

            // Local file header
            appendUInt32LE(&zip, 0x04034B50)
            appendUInt16LE(&zip, 20)
            appendUInt16LE(&zip, 0)
            appendUInt16LE(&zip, method)
            appendUInt16LE(&zip, 0)
            appendUInt16LE(&zip, 0)
            appendUInt32LE(&zip, crc)
            appendUInt32LE(&zip, UInt32(payload.count))
            appendUInt32LE(&zip, UInt32(rawData.count))
            appendUInt16LE(&zip, UInt16(nameData.count))
            appendUInt16LE(&zip, 0)
            zip.append(nameData)
            zip.append(payload)

            // Central directory header
            appendUInt32LE(&centralDir, 0x02014B50)
            appendUInt16LE(&centralDir, 20)
            appendUInt16LE(&centralDir, 20)
            appendUInt16LE(&centralDir, 0)
            appendUInt16LE(&centralDir, method)
            appendUInt16LE(&centralDir, 0)
            appendUInt16LE(&centralDir, 0)
            appendUInt32LE(&centralDir, crc)
            appendUInt32LE(&centralDir, UInt32(payload.count))
            appendUInt32LE(&centralDir, UInt32(rawData.count))
            appendUInt16LE(&centralDir, UInt16(nameData.count))
            appendUInt16LE(&centralDir, 0)
            appendUInt16LE(&centralDir, 0)
            appendUInt16LE(&centralDir, 0)
            appendUInt16LE(&centralDir, 0)
            appendUInt32LE(&centralDir, 0)
            appendUInt32LE(&centralDir, localOffset)
            centralDir.append(nameData)
        }

        let cdOffset = UInt32(zip.count)
        let cdSize = UInt32(centralDir.count)
        zip.append(centralDir)

        // End of central directory
        appendUInt32LE(&zip, 0x06054B50)
        appendUInt16LE(&zip, 0)
        appendUInt16LE(&zip, 0)
        appendUInt16LE(&zip, UInt16(entries.count))
        appendUInt16LE(&zip, UInt16(entries.count))
        appendUInt32LE(&zip, cdSize)
        appendUInt32LE(&zip, cdOffset)
        appendUInt16LE(&zip, 0)

        let tempURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("ipafetch-inspector-test-\(UUID().uuidString).ipa")
        try zip.write(to: tempURL)
        return tempURL
    }

    private func xmlPlist(execName: String) -> Data {
        let xml = """
        <?xml version="1.0" encoding="UTF-8"?>
        <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
        <plist version="1.0"><dict>
          <key>CFBundleExecutable</key>
          <string>\(execName)</string>
        </dict></plist>
        """
        return Data(xml.utf8)
    }

    // MARK: - Tests

    func testDecryptedArm64Passes() throws {
        for useDeflate in [false, true] {
            let ipa = try writeTempIpa(entries: [
                ("Payload/Demo.app/Info.plist", xmlPlist(execName: "Demo"), useDeflate),
                ("Payload/Demo.app/Demo", buildThinMachO64(cpuType: cpuTypeARM64, cryptId: 0), useDeflate),
            ])
            defer { try? FileManager.default.removeItem(at: ipa) }

            let report = IpaPackageInspector.inspect(fileURL: ipa)
            XCTAssertEqual(report.status, .decrypted, "deflate=\(useDeflate)")
            XCTAssertEqual(report.executableEntry, "Payload/Demo.app/Demo")
        }
    }

    func testEncryptedArm64IsBlocked() throws {
        let ipa = try writeTempIpa(entries: [
            ("Payload/Demo.app/Info.plist", xmlPlist(execName: "Demo"), true),
            ("Payload/Demo.app/Demo", buildThinMachO64(cpuType: cpuTypeARM64, cryptId: 1), true),
        ])
        defer { try? FileManager.default.removeItem(at: ipa) }

        let report = IpaPackageInspector.inspect(fileURL: ipa)
        XCTAssertEqual(report.status, .encrypted)
    }

    func testArm32OnlyIsRejectedAsUnsupported() throws {
        let ipa = try writeTempIpa(entries: [
            ("Payload/OldApp.app/Info.plist", xmlPlist(execName: "OldApp"), false),
            ("Payload/OldApp.app/OldApp", buildThinMachO32(cpuType: cpuTypeARM, cryptId: 0), false),
        ])
        defer { try? FileManager.default.removeItem(at: ipa) }

        let report = IpaPackageInspector.inspect(fileURL: ipa)
        XCTAssertEqual(report.status, .unsupported32Bit)
    }

    func testFatWithDecryptedArm64Passes() throws {
        let armv7 = buildThinMachO32(cpuType: cpuTypeARM, cryptId: 0)
        let arm64 = buildThinMachO64(cpuType: cpuTypeARM64, cryptId: 0)
        let fat = buildFatBinary(slices: [
            (cpuTypeARM, armv7),
            (cpuTypeARM64, arm64),
        ])
        let ipa = try writeTempIpa(entries: [
            ("Payload/FatOk.app/Info.plist", xmlPlist(execName: "FatOk"), true),
            ("Payload/FatOk.app/FatOk", fat, true),
        ])
        defer { try? FileManager.default.removeItem(at: ipa) }

        let report = IpaPackageInspector.inspect(fileURL: ipa)
        XCTAssertEqual(report.status, .decrypted)
        XCTAssertEqual(report.executableEntry, "Payload/FatOk.app/FatOk")
    }

    func testFatWithEncryptedArm64IsBlocked() throws {
        let armv7 = buildThinMachO32(cpuType: cpuTypeARM, cryptId: 0)
        let arm64Encrypted = buildThinMachO64(cpuType: cpuTypeARM64, cryptId: 1)
        let fat = buildFatBinary(slices: [
            (cpuTypeARM, armv7),
            (cpuTypeARM64, arm64Encrypted),
        ])
        let dummyPlist = Data("bplist00dummy".utf8)
        let ipa = try writeTempIpa(entries: [
            ("Payload/FatEnc.app/Info.plist", dummyPlist, false),
            ("Payload/FatEnc.app/FatEnc", fat, false),
            ("Payload/FatEnc.app/Other.png", Data(count: 256), false),
        ])
        defer { try? FileManager.default.removeItem(at: ipa) }

        let report = IpaPackageInspector.inspect(fileURL: ipa)
        XCTAssertEqual(report.status, .encrypted)
        XCTAssertEqual(report.executableEntry, "Payload/FatEnc.app/FatEnc")
    }

    func testXmlPlistExtractsMetadataAndVersion() throws {
        let xml = """
        <?xml version="1.0" encoding="UTF-8"?>
        <plist version="1.0"><dict>
          <key>CFBundleExecutable</key><string>SampleApp</string>
          <key>CFBundleIdentifier</key><string>com.example.sample</string>
          <key>CFBundleShortVersionString</key><string>2.4.1</string>
          <key>CFBundleVersion</key><string>241</string>
          <key>CFBundleDisplayName</key><string>Sample 中文</string>
        </dict></plist>
        """
        let ipa = try writeTempIpa(entries: [
            ("Payload/SampleApp.app/Info.plist", Data(xml.utf8), true),
            ("Payload/SampleApp.app/SampleApp", buildThinMachO64(cpuType: cpuTypeARM64, cryptId: 0), true),
        ])
        defer { try? FileManager.default.removeItem(at: ipa) }

        let report = IpaPackageInspector.inspect(fileURL: ipa)
        XCTAssertEqual(report.status, .decrypted)
        XCTAssertEqual(report.bundleId, "com.example.sample")
        XCTAssertEqual(report.version, "2.4.1")
        XCTAssertEqual(report.appName, "Sample 中文")
        XCTAssertEqual(report.executableEntry, "Payload/SampleApp.app/SampleApp")
    }

    func testBinaryPlist00ExtractsMetadataAndExecutable() throws {
        let dict: [String: Any] = [
            "CFBundleExecutable": "RealMainBin",
            "CFBundleIdentifier": "com.demo.bplistapp",
            "CFBundleShortVersionString": "3.1.0-beta.2",
            "CFBundleDisplayName": "测试应用",
        ]
        let bplist = try PropertyListSerialization.data(
            fromPropertyList: dict,
            format: .binary,
            options: 0
        )
        XCTAssertTrue(bplist.starts(with: Data("bplist00".utf8)))

        let ipa = try writeTempIpa(entries: [
            ("Payload/BplistApp.app/Info.plist", bplist, true),
            ("Payload/BplistApp.app/RealMainBin", buildThinMachO64(cpuType: cpuTypeARM64, cryptId: 0), true),
            ("Payload/BplistApp.app/OtherLargerFake", Data(count: 512), false),
        ])
        defer { try? FileManager.default.removeItem(at: ipa) }

        let report = IpaPackageInspector.inspect(fileURL: ipa)
        XCTAssertEqual(report.status, .decrypted)
        XCTAssertEqual(report.executableEntry, "Payload/BplistApp.app/RealMainBin")
        XCTAssertEqual(report.bundleId, "com.demo.bplistapp")
        XCTAssertEqual(report.version, "3.1.0-beta.2")
        XCTAssertEqual(report.appName, "测试应用")
    }

    func testCorruptedTinyAndMissingFilesFallbackToUnknown() throws {
        let corruptURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("ipafetch-corrupt-\(UUID().uuidString).ipa")
        try Data("not a valid zip archive at all".utf8).write(to: corruptURL)
        defer { try? FileManager.default.removeItem(at: corruptURL) }
        XCTAssertEqual(IpaPackageInspector.inspect(fileURL: corruptURL).status, .unknown)

        let tinyURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("ipafetch-tiny-\(UUID().uuidString).ipa")
        try Data("short".utf8).write(to: tinyURL)
        defer { try? FileManager.default.removeItem(at: tinyURL) }
        XCTAssertEqual(IpaPackageInspector.inspect(fileURL: tinyURL).status, .unknown)

        let missingURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("ipafetch-missing-\(UUID().uuidString).ipa")
        XCTAssertEqual(IpaPackageInspector.inspect(fileURL: missingURL).status, .unknown)
    }

    func testFatWithCorruptedArm64SliceReturnsUnknown() throws {
        let armv7 = buildThinMachO32(cpuType: cpuTypeARM, cryptId: 0)
        let corruptedArm64 = Data(repeating: 0x41, count: 64)
        let fat = buildFatBinary(slices: [
            (cpuTypeARM, armv7),
            (cpuTypeARM64, corruptedArm64),
        ])
        let ipa = try writeTempIpa(entries: [
            ("Payload/BadFat.app/Info.plist", xmlPlist(execName: "BadFat"), false),
            ("Payload/BadFat.app/BadFat", fat, false),
        ])
        defer { try? FileManager.default.removeItem(at: ipa) }

        let report = IpaPackageInspector.inspect(fileURL: ipa)
        XCTAssertEqual(report.status, .unknown)
    }

    func testFatWithOutOfBoundsOffsetReturnsUnknown() throws {
        var header = Data()
        appendUInt32BE(&header, fatMagic)
        appendUInt32BE(&header, 1)
        appendUInt32BE(&header, cpuTypeARM64)
        appendUInt32BE(&header, 0) // cpusubtype
        appendUInt32BE(&header, 0x7FFF_0000) // offset far beyond file size and cap
        appendUInt32BE(&header, 64)
        appendUInt32BE(&header, 0) // align

        let ipa = try writeTempIpa(entries: [
            ("Payload/OobFat.app/Info.plist", xmlPlist(execName: "OobFat"), false),
            ("Payload/OobFat.app/OobFat", header, false),
        ])
        defer { try? FileManager.default.removeItem(at: ipa) }

        let report = IpaPackageInspector.inspect(fileURL: ipa)
        XCTAssertEqual(report.status, .unknown)
    }

    func testExcessiveNcmdsReturnsUnknown() throws {
        var out = Data()
        appendUInt32LE(&out, mhMagic64)
        appendUInt32LE(&out, cpuTypeARM64)
        appendUInt32LE(&out, 0) // cpusubtype
        appendUInt32LE(&out, 2) // MH_EXECUTE
        appendUInt32LE(&out, 5000) // exceeds maxLoadCommands (4096)
        appendUInt32LE(&out, 0) // sizeofcmds
        appendUInt32LE(&out, 0) // flags
        appendUInt32LE(&out, 0) // reserved

        let ipa = try writeTempIpa(entries: [
            ("Payload/ManyCmds.app/Info.plist", xmlPlist(execName: "ManyCmds"), false),
            ("Payload/ManyCmds.app/ManyCmds", out, false),
        ])
        defer { try? FileManager.default.removeItem(at: ipa) }

        let report = IpaPackageInspector.inspect(fileURL: ipa)
        XCTAssertEqual(report.status, .unknown)
    }
}
