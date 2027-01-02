import Foundation
import zlib

enum IpaDrmStatus: String {
    case decrypted = "DECRYPTED"
    case encrypted = "ENCRYPTED"
    case unsupported32Bit = "UNSUPPORTED_32BIT"
    case unknown = "UNKNOWN"
}

struct IpaPackageReport {
    let status: IpaDrmStatus
    let executableEntry: String?
    let detail: String?
    let bundleId: String?
    let version: String?
    let appName: String?
}

/// 零依赖流式解析 .ipa/.tipa 的 ZIP Central Directory，并通过 zlib 按条目解压头部字节。
/// 仅读取 Info.plist 与主 Mach-O 头部以校验 FairPlay 加密状态与 ARM64 架构，不解压整包到磁盘。
enum IpaPackageInspector {
    private static let maxInfoPlistBytes = 512 * 1024
    private static let maxHeaderReadBytes = 128 * 1024
    private static let maxFatArchCount = 16
    private static let maxFatSliceOffset: UInt64 = 512 * 1024 * 1024
    private static let maxLoadCommands: UInt32 = 4096
    private static let maxCentralDirectoryBytes = 16 * 1024 * 1024
    private static let maxCentralDirectoryEntries = 100_000
    private static let inflateChunkSize = 16 * 1024

    private static let sigEOCD: UInt32 = 0x06054B50
    private static let sigZip64EOCDLocator: UInt32 = 0x07064B50
    private static let sigZip64EOCD: UInt32 = 0x06064B50
    private static let sigCentralDir: UInt32 = 0x02014B50
    private static let sigLocalHeader: UInt32 = 0x04034B50

    private static let mhMagic: UInt32 = 0xFEEDFACE
    private static let mhCigam: UInt32 = 0xCEFAEDFE
    private static let mhMagic64: UInt32 = 0xFEEDFACF
    private static let mhCigam64: UInt32 = 0xCFFAEDFE

    private static let fatMagic: UInt32 = 0xCAFEBABE
    private static let fatCigam: UInt32 = 0xBEBAFECA
    private static let fatMagic64: UInt32 = 0xCAFEBABF
    private static let fatCigam64: UInt32 = 0xBFBAFECA

    private static let lcEncryptionInfo: UInt32 = 0x21
    private static let lcEncryptionInfo64: UInt32 = 0x2C

    private static let cpuTypeARM: UInt32 = 0x0000000C
    private static let cpuTypeARM64: UInt32 = 0x0100000C

    private struct ZipEntry {
        let name: String
        let compressionMethod: UInt16
        let compressedSize: UInt64
        let uncompressedSize: UInt64
        let localHeaderOffset: UInt64
    }

    private struct InfoPlistMetadata {
        let executable: String?
        let bundleId: String?
        let shortVersion: String?
        let buildVersion: String?
        let displayName: String?
        let bundleName: String?

        var resolvedVersion: String? {
            if let s = shortVersion?.trimmingCharacters(in: .whitespacesAndNewlines), !s.isEmpty {
                return s
            }
            if let b = buildVersion?.trimmingCharacters(in: .whitespacesAndNewlines), !b.isEmpty {
                return b
            }
            return nil
        }

        var resolvedAppName: String? {
            if let d = displayName?.trimmingCharacters(in: .whitespacesAndNewlines), !d.isEmpty {
                return d
            }
            if let n = bundleName?.trimmingCharacters(in: .whitespacesAndNewlines), !n.isEmpty {
                return n
            }
            return nil
        }
    }

    private struct SliceInfo {
        let cpuType: UInt32
        let hasEncryptionInfo: Bool
        let cryptId: UInt32
        let isUnparsed: Bool

        init(cpuType: UInt32, hasEncryptionInfo: Bool, cryptId: UInt32, isUnparsed: Bool = false) {
            self.cpuType = cpuType
            self.hasEncryptionInfo = hasEncryptionInfo
            self.cryptId = cryptId
            self.isUnparsed = isUnparsed
        }
    }

    static func inspect(fileURL: URL) -> IpaPackageReport {
        let fileManager = FileManager.default
        guard fileManager.fileExists(atPath: fileURL.path),
              let attrs = try? fileManager.attributesOfItem(atPath: fileURL.path),
              let fileSizeNum = attrs[.size] as? NSNumber else {
            return IpaPackageReport(
                status: .unknown,
                executableEntry: nil,
                detail: "文件不存在或无法获取大小",
                bundleId: nil,
                version: nil,
                appName: nil
            )
        }

        let fileSize = fileSizeNum.uint64Value
        if fileSize < 22 {
            return IpaPackageReport(
                status: .unknown,
                executableEntry: nil,
                detail: "文件体积异常",
                bundleId: nil,
                version: nil,
                appName: nil
            )
        }

        guard let handle = try? FileHandle(forReadingFrom: fileURL) else {
            return IpaPackageReport(
                status: .unknown,
                executableEntry: nil,
                detail: "无法打开安装包文件",
                bundleId: nil,
                version: nil,
                appName: nil
            )
        }
        defer { try? handle.close() }

        guard let cdData = readCentralDirectory(from: handle, fileSize: fileSize) else {
            return IpaPackageReport(
                status: .unknown,
                executableEntry: nil,
                detail: "未找到有效的 ZIP 中央目录",
                bundleId: nil,
                version: nil,
                appName: nil
            )
        }

        guard let (appPrefix, directEntries) = collectPrimaryAppEntries(from: cdData) else {
            return IpaPackageReport(
                status: .unknown,
                executableEntry: nil,
                detail: "未找到 Payload/*.app 目录",
                bundleId: nil,
                version: nil,
                appName: nil
            )
        }

        let metadata = readInfoPlistMetadata(
            appPrefix: appPrefix,
            directEntries: directEntries,
            from: handle
        )

        guard let mainEntry = resolveMainExecutableEntry(
            appPrefix: appPrefix,
            execName: metadata?.executable,
            directEntries: directEntries,
            cdData: cdData,
            from: handle
        ) else {
            return IpaPackageReport(
                status: .unknown,
                executableEntry: nil,
                detail: "未定位到主可执行文件",
                bundleId: metadata?.bundleId,
                version: metadata?.resolvedVersion,
                appName: metadata?.resolvedAppName
            )
        }

        let base = inspectExecutableEntry(mainEntry, from: handle)
        return IpaPackageReport(
            status: base.status,
            executableEntry: base.executableEntry,
            detail: base.detail,
            bundleId: metadata?.bundleId,
            version: metadata?.resolvedVersion,
            appName: metadata?.resolvedAppName
        )
    }

    // MARK: - ZIP Central Directory Parsing

    private static func readCentralDirectory(from handle: FileHandle, fileSize: UInt64) -> Data? {
        let maxTail = UInt64(min(fileSize, 65_557))
        let tailOffset = fileSize - maxTail
        guard let tail = readBytes(from: handle, offset: tailOffset, count: Int(maxTail)),
              tail.count >= 22 else {
            return nil
        }

        var eocdPos: Int?
        var cursor = tail.count - 22
        while cursor >= 0 {
            if readUInt32LE(tail, at: cursor) == sigEOCD {
                let commentLen = Int(readUInt16LE(tail, at: cursor + 20))
                if cursor + 22 + commentLen == tail.count {
                    eocdPos = cursor
                    break
                }
            }
            if cursor == 0 { break }
            cursor -= 1
        }
        guard let pos = eocdPos else {
            return nil
        }

        let totalEntries32 = UInt64(readUInt16LE(tail, at: pos + 10))
        var cdSize = UInt64(readUInt32LE(tail, at: pos + 12))
        var cdOffset = UInt64(readUInt32LE(tail, at: pos + 16))

        let needsZip64 = totalEntries32 == 0xFFFF || cdSize == 0xFFFFFFFF || cdOffset == 0xFFFFFFFF
        if needsZip64 {
            let eocdFileOffset = tailOffset + UInt64(pos)
            guard eocdFileOffset >= 20,
                  let locator = readBytes(from: handle, offset: eocdFileOffset - 20, count: 20),
                  locator.count == 20,
                  readUInt32LE(locator, at: 0) == sigZip64EOCDLocator else {
                return nil
            }
            let zip64EocdOffset = readUInt64LE(locator, at: 8)
            guard fileSize >= 56,
                  zip64EocdOffset <= fileSize - 56,
                  let z64 = readBytes(from: handle, offset: zip64EocdOffset, count: 56),
                  z64.count == 56,
                  readUInt32LE(z64, at: 0) == sigZip64EOCD else {
                return nil
            }
            cdSize = readUInt64LE(z64, at: 40)
            cdOffset = readUInt64LE(z64, at: 48)
        }

        guard cdSize > 0,
              cdSize <= UInt64(maxCentralDirectoryBytes),
              cdOffset <= fileSize,
              cdSize <= fileSize - cdOffset else {
            return nil
        }

        return readBytes(from: handle, offset: cdOffset, count: Int(cdSize))
    }

    private static func iterateCentralDirectory(
        _ cdData: Data,
        visitor: (_ name: String, _ entryBuilder: () -> ZipEntry) -> Bool
    ) {
        var offset = 0
        var count = 0
        let total = cdData.count

        while offset + 46 <= total && count < maxCentralDirectoryEntries {
            if readUInt32LE(cdData, at: offset) != sigCentralDir {
                break
            }
            count += 1

            let nameLen = Int(readUInt16LE(cdData, at: offset + 28))
            let extraLen = Int(readUInt16LE(cdData, at: offset + 30))
            let commentLen = Int(readUInt16LE(cdData, at: offset + 32))
            let nextOffset = offset + 46 + nameLen + extraLen + commentLen
            if nextOffset > total {
                break
            }

            let nameStart = cdData.startIndex + offset + 46
            let nameEnd = nameStart + nameLen
            let name = String(data: cdData[nameStart..<nameEnd], encoding: .utf8)
                ?? String(data: cdData[nameStart..<nameEnd], encoding: .isoLatin1)
                ?? ""

            let entryOffset = offset
            let shouldContinue = visitor(name) {
                let method = readUInt16LE(cdData, at: entryOffset + 10)
                var compSize = UInt64(readUInt32LE(cdData, at: entryOffset + 20))
                var uncompSize = UInt64(readUInt32LE(cdData, at: entryOffset + 24))
                var localOffset = UInt64(readUInt32LE(cdData, at: entryOffset + 42))

                if compSize == 0xFFFFFFFF || uncompSize == 0xFFFFFFFF || localOffset == 0xFFFFFFFF {
                    let extraStart = entryOffset + 46 + nameLen
                    let extraEnd = extraStart + extraLen
                    parseZip64ExtraField(
                        cdData,
                        start: extraStart,
                        end: extraEnd,
                        uncompressedSize: &uncompSize,
                        compressedSize: &compSize,
                        localHeaderOffset: &localOffset
                    )
                }

                return ZipEntry(
                    name: name,
                    compressionMethod: method,
                    compressedSize: compSize,
                    uncompressedSize: uncompSize,
                    localHeaderOffset: localOffset
                )
            }

            if !shouldContinue {
                break
            }
            offset = nextOffset
        }
    }

    private static func parseZip64ExtraField(
        _ data: Data,
        start: Int,
        end: Int,
        uncompressedSize: inout UInt64,
        compressedSize: inout UInt64,
        localHeaderOffset: inout UInt64
    ) {
        var pos = start
        while pos + 4 <= end {
            let headerId = readUInt16LE(data, at: pos)
            let fieldSize = Int(readUInt16LE(data, at: pos + 2))
            let fieldStart = pos + 4
            let fieldEnd = fieldStart + fieldSize
            if fieldEnd > end {
                break
            }
            if headerId == 0x0001 {
                var cursor = fieldStart
                if uncompressedSize == 0xFFFFFFFF && cursor + 8 <= fieldEnd {
                    uncompressedSize = readUInt64LE(data, at: cursor)
                    cursor += 8
                }
                if compressedSize == 0xFFFFFFFF && cursor + 8 <= fieldEnd {
                    compressedSize = readUInt64LE(data, at: cursor)
                    cursor += 8
                }
                if localHeaderOffset == 0xFFFFFFFF && cursor + 8 <= fieldEnd {
                    localHeaderOffset = readUInt64LE(data, at: cursor)
                }
                break
            }
            pos = fieldEnd
        }
    }

    private static func collectPrimaryAppEntries(from cdData: Data) -> (String, [ZipEntry])? {
        var primaryPrefix: String?
        var directEntries: [ZipEntry] = []

        iterateCentralDirectory(cdData) { name, builder in
            guard name.hasPrefix("Payload/") else { return true }
            let rest = name.dropFirst("Payload/".count)
            guard let slashIdx = rest.firstIndex(of: "/") else { return true }
            let topDir = rest[..<slashIdx]
            guard topDir.hasSuffix(".app") else { return true }

            let prefix = "Payload/\(topDir)/"
            if primaryPrefix == nil {
                primaryPrefix = prefix
            }
            guard prefix == primaryPrefix else { return true }

            let relative = rest[rest.index(after: slashIdx)...]
            if relative.isEmpty || relative.contains("/") {
                return true
            }
            directEntries.append(builder())
            return true
        }

        guard let prefix = primaryPrefix else {
            return nil
        }
        return (prefix, directEntries)
    }

    private static func findEntry(named target: String, in cdData: Data) -> ZipEntry? {
        var found: ZipEntry?
        iterateCentralDirectory(cdData) { name, builder in
            if name == target {
                found = builder()
                return false
            }
            return true
        }
        return found
    }

    // MARK: - Streaming ZIP Entry Reader (zlib)

    private static func readEntry(
        _ entry: ZipEntry,
        from handle: FileHandle,
        skipBytes: UInt64 = 0,
        maxBytes: Int
    ) -> Data? {
        guard maxBytes > 0,
              let localHeader = readBytes(from: handle, offset: entry.localHeaderOffset, count: 30),
              localHeader.count == 30,
              readUInt32LE(localHeader, at: 0) == sigLocalHeader else {
            return nil
        }

        let nameLen = UInt64(readUInt16LE(localHeader, at: 26))
        let extraLen = UInt64(readUInt16LE(localHeader, at: 28))
        let (baseOffset, overflow1) = entry.localHeaderOffset.addingReportingOverflow(30)
        guard !overflow1 else { return nil }
        let (withName, overflow2) = baseOffset.addingReportingOverflow(nameLen)
        guard !overflow2 else { return nil }
        let (dataOffset, overflow3) = withName.addingReportingOverflow(extraLen)
        guard !overflow3 else { return nil }

        if entry.compressionMethod == 0 {
            if skipBytes >= entry.uncompressedSize {
                return Data()
            }
            let available = entry.uncompressedSize - skipBytes
            let toRead = Int(min(UInt64(maxBytes), available))
            let (readOffset, overflow4) = dataOffset.addingReportingOverflow(skipBytes)
            guard !overflow4 else { return nil }
            return readBytes(from: handle, offset: readOffset, count: toRead)
        }

        if entry.compressionMethod == 8 {
            return inflateEntry(
                from: handle,
                dataOffset: dataOffset,
                compressedSize: entry.compressedSize,
                skipBytes: skipBytes,
                maxBytes: maxBytes
            )
        }

        return nil
    }

    private static func inflateEntry(
        from handle: FileHandle,
        dataOffset: UInt64,
        compressedSize: UInt64,
        skipBytes: UInt64,
        maxBytes: Int
    ) -> Data? {
        var stream = z_stream()
        let initStatus = inflateInit2_(
            &stream,
            -15,
            ZLIB_VERSION,
            Int32(MemoryLayout<z_stream>.size)
        )
        guard initStatus == Z_OK else {
            return nil
        }
        defer { inflateEnd(&stream) }

        var remainingCompressed = compressedSize
        var currentOffset = dataOffset
        var remainingSkip = skipBytes
        var output = Data()
        output.reserveCapacity(min(maxBytes, inflateChunkSize))
        var scratch = [UInt8](repeating: 0, count: inflateChunkSize)

        var streamEnded = false
        while output.count < maxBytes && !streamEnded {
            let chunk: Data
            if remainingCompressed > 0 {
                let toRead = Int(min(UInt64(inflateChunkSize), remainingCompressed))
                guard let readData = readBytes(from: handle, offset: currentOffset, count: toRead),
                      !readData.isEmpty else {
                    break
                }
                chunk = readData
                currentOffset += UInt64(readData.count)
                remainingCompressed -= UInt64(readData.count)
            } else {
                chunk = Data()
            }

            let failed = chunk.withUnsafeBytes { rawIn -> Bool in
                let inPtr = rawIn.bindMemory(to: Bytef.self).baseAddress
                stream.avail_in = uInt(chunk.count)
                stream.next_in = UnsafeMutablePointer<Bytef>(mutating: inPtr)

                var didFail = false
                while output.count < maxBytes && !streamEnded {
                    let prevAvailIn = stream.avail_in
                    var produced = 0
                    let status: Int32 = scratch.withUnsafeMutableBytes { rawOut in
                        let outPtr = rawOut.bindMemory(to: Bytef.self).baseAddress
                        stream.avail_out = uInt(inflateChunkSize)
                        stream.next_out = outPtr
                        let flushMode = remainingCompressed == 0 ? Z_FINISH : Z_NO_FLUSH
                        let code = inflate(&stream, flushMode)
                        produced = inflateChunkSize - Int(stream.avail_out)
                        return code
                    }

                    if produced > 0 {
                        if remainingSkip >= UInt64(produced) {
                            remainingSkip -= UInt64(produced)
                        } else {
                            let startIdx = Int(remainingSkip)
                            remainingSkip = 0
                            let needed = maxBytes - output.count
                            let take = min(produced - startIdx, needed)
                            if take > 0 {
                                output.append(contentsOf: scratch[startIdx..<(startIdx + take)])
                            }
                        }
                    }

                    if status == Z_STREAM_END {
                        streamEnded = true
                        break
                    }
                    if status == Z_BUF_ERROR && produced == 0 {
                        break
                    }
                    if status != Z_OK {
                        didFail = true
                        break
                    }
                    if stream.avail_in == 0 && produced == 0 {
                        break
                    }
                    if chunk.isEmpty && prevAvailIn == stream.avail_in && produced == 0 {
                        break
                    }
                }
                return didFail
            }

            if failed {
                return nil
            }
            if chunk.isEmpty && stream.avail_in == 0 {
                break
            }
        }

        return output
    }

    // MARK: - Info.plist & Executable Resolution

    private static func readInfoPlistMetadata(
        appPrefix: String,
        directEntries: [ZipEntry],
        from handle: FileHandle
    ) -> InfoPlistMetadata? {
        let targetName = "\(appPrefix)Info.plist"
        guard let plistEntry = directEntries.first(where: { $0.name == targetName }),
              let data = readEntry(plistEntry, from: handle, maxBytes: maxInfoPlistBytes),
              !data.isEmpty,
              let plist = try? PropertyListSerialization.propertyList(
                from: data,
                options: [],
                format: nil
              ) as? [String: Any] else {
            return nil
        }

        return InfoPlistMetadata(
            executable: plist["CFBundleExecutable"] as? String,
            bundleId: (plist["CFBundleIdentifier"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines),
            shortVersion: plist["CFBundleShortVersionString"] as? String,
            buildVersion: plist["CFBundleVersion"] as? String,
            displayName: plist["CFBundleDisplayName"] as? String,
            bundleName: plist["CFBundleName"] as? String
        )
    }

    private static func resolveMainExecutableEntry(
        appPrefix: String,
        execName: String?,
        directEntries: [ZipEntry],
        cdData: Data,
        from handle: FileHandle
    ) -> ZipEntry? {
        if let rawExec = execName?.trimmingCharacters(in: .whitespacesAndNewlines), !rawExec.isEmpty {
            let safeExec = rawExec.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
            if !safeExec.isEmpty && !safeExec.contains("..") {
                let targetName = "\(appPrefix)\(safeExec)"
                if let hit = directEntries.first(where: { $0.name == targetName }) {
                    return hit
                }
                if safeExec.contains("/"), let deepHit = findEntry(named: targetName, in: cdData) {
                    return deepHit
                }
            }
        }

        let excludedExtensions: Set<String> = [
            "plist", "png", "car", "nib", "strings", "mobileprovision",
        ]
        var bestEntry: ZipEntry?
        var bestSize: UInt64 = 0

        for entry in directEntries {
            let relative = String(entry.name.dropFirst(appPrefix.count))
            let lower = relative.lowercased()
            if lower == "info.plist" || lower == "pkginfo" {
                continue
            }
            let ext = (relative as NSString).pathExtension.lowercased()
            if excludedExtensions.contains(ext) {
                continue
            }
            if hasMachOMagic(entry, from: handle) {
                if bestEntry == nil || entry.uncompressedSize > bestSize {
                    bestEntry = entry
                    bestSize = entry.uncompressedSize
                }
            }
        }
        return bestEntry
    }

    private static func hasMachOMagic(_ entry: ZipEntry, from handle: FileHandle) -> Bool {
        guard let magicData = readEntry(entry, from: handle, maxBytes: 4),
              magicData.count >= 4 else {
            return false
        }
        let magicBe = readUInt32BE(magicData, at: 0)
        return isThinMachOMagic(magicBe) || isFatMagic(magicBe)
    }

    // MARK: - Mach-O Parsing

    private static func inspectExecutableEntry(_ entry: ZipEntry, from handle: FileHandle) -> IpaPackageReport {
        guard let header = readEntry(entry, from: handle, maxBytes: maxHeaderReadBytes),
              header.count >= 28 else {
            return IpaPackageReport(
                status: .unknown,
                executableEntry: entry.name,
                detail: "可执行文件头部过短",
                bundleId: nil,
                version: nil,
                appName: nil
            )
        }

        let magicBe = readUInt32BE(header, at: 0)
        if isThinMachOMagic(magicBe) {
            guard let slice = parseThinSlice(header) else {
                return IpaPackageReport(
                    status: .unknown,
                    executableEntry: entry.name,
                    detail: "单架构 Mach-O 解析失败",
                    bundleId: nil,
                    version: nil,
                    appName: nil
                )
            }
            return evaluateSlices(entryName: entry.name, slices: [slice])
        }

        if isFatMagic(magicBe) {
            let slices = parseFatSlices(entry: entry, fatHeader: header, magicBe: magicBe, from: handle)
            if slices.isEmpty {
                return IpaPackageReport(
                    status: .unknown,
                    executableEntry: entry.name,
                    detail: "Fat 切片列表为空或解析失败",
                    bundleId: nil,
                    version: nil,
                    appName: nil
                )
            }
            return evaluateSlices(entryName: entry.name, slices: slices)
        }

        return IpaPackageReport(
            status: .unknown,
            executableEntry: entry.name,
            detail: "未识别的 Mach-O 魔数",
            bundleId: nil,
            version: nil,
            appName: nil
        )
    }

    private static func evaluateSlices(entryName: String, slices: [SliceInfo]) -> IpaPackageReport {
        if let encrypted = slices.first(where: {
            !$0.isUnparsed && $0.cpuType == cpuTypeARM64 && $0.hasEncryptionInfo && $0.cryptId != 0
        }) {
            return IpaPackageReport(
                status: .encrypted,
                executableEntry: entryName,
                detail: "ARM64 切片检测到 cryptid=\(encrypted.cryptId)",
                bundleId: nil,
                version: nil,
                appName: nil
            )
        }

        if slices.contains(where: { $0.isUnparsed && ($0.cpuType == cpuTypeARM64 || $0.cpuType == 0) }) {
            return IpaPackageReport(
                status: .unknown,
                executableEntry: entryName,
                detail: "ARM64 切片解析失败或偏移越界",
                bundleId: nil,
                version: nil,
                appName: nil
            )
        }

        let arm64Slices = slices.filter { !$0.isUnparsed && $0.cpuType == cpuTypeARM64 }
        if arm64Slices.isEmpty {
            if slices.contains(where: { $0.isUnparsed }) {
                return IpaPackageReport(
                    status: .unknown,
                    executableEntry: entryName,
                    detail: "部分架构切片解析失败",
                    bundleId: nil,
                    version: nil,
                    appName: nil
                )
            }
            let has32Bit = slices.contains { $0.cpuType == cpuTypeARM }
            let detail = has32Bit ? "仅包含 32 位 ARM 架构" : "不包含 ARM64 架构切片"
            return IpaPackageReport(
                status: .unsupported32Bit,
                executableEntry: entryName,
                detail: detail,
                bundleId: nil,
                version: nil,
                appName: nil
            )
        }

        return IpaPackageReport(
            status: .decrypted,
            executableEntry: entryName,
            detail: "已通过 ARM64 明文校验",
            bundleId: nil,
            version: nil,
            appName: nil
        )
    }

    private static func parseFatSlices(
        entry: ZipEntry,
        fatHeader: Data,
        magicBe: UInt32,
        from handle: FileHandle
    ) -> [SliceInfo] {
        let isBigEndian = magicBe == fatMagic || magicBe == fatMagic64
        let isFat64 = magicBe == fatMagic64 || magicBe == fatCigam64
        let rawArchCount = Int(readUInt32(fatHeader, at: 4, bigEndian: isBigEndian))
        if rawArchCount <= 0 || rawArchCount > maxFatArchCount {
            return []
        }

        let entryStructSize = isFat64 ? 32 : 20
        let tableEnd = 8 + rawArchCount * entryStructSize
        if tableEnd > fatHeader.count {
            return []
        }

        var results: [SliceInfo] = []
        results.reserveCapacity(rawArchCount)

        for i in 0..<rawArchCount {
            let base = 8 + i * entryStructSize
            let cpuType = readUInt32(fatHeader, at: base, bigEndian: isBigEndian)
            let offset: UInt64 = isFat64
                ? readUInt64(fatHeader, at: base + 8, bigEndian: isBigEndian)
                : UInt64(readUInt32(fatHeader, at: base + 8, bigEndian: isBigEndian))
            let offsetValid = offset > 0 &&
                offset <= maxFatSliceOffset &&
                offset < entry.uncompressedSize
            guard offsetValid else {
                results.append(SliceInfo(cpuType: cpuType, hasEncryptionInfo: false, cryptId: 0, isUnparsed: true))
                continue
            }

            if let sliceHeader = readEntry(entry, from: handle, skipBytes: offset, maxBytes: maxHeaderReadBytes),
               let parsed = parseThinSlice(sliceHeader) {
                results.append(parsed)
            } else {
                results.append(SliceInfo(cpuType: cpuType, hasEncryptionInfo: false, cryptId: 0, isUnparsed: true))
            }
        }
        return results
    }

    private static func parseThinSlice(_ data: Data) -> SliceInfo? {
        guard data.count >= 28 else { return nil }
        let magicBe = readUInt32BE(data, at: 0)
        let isBigEndian: Bool
        let is64: Bool

        switch magicBe {
        case mhMagic:
            isBigEndian = true
            is64 = false
        case mhCigam:
            isBigEndian = false
            is64 = false
        case mhMagic64:
            isBigEndian = true
            is64 = true
        case mhCigam64:
            isBigEndian = false
            is64 = true
        default:
            return nil
        }

        let headerSize = is64 ? 32 : 28
        guard data.count >= headerSize else { return nil }

        let cpuType = readUInt32(data, at: 4, bigEndian: isBigEndian)
        let ncmdsU32 = readUInt32(data, at: 16, bigEndian: isBigEndian)
        let sizeOfCmdsU32 = readUInt32(data, at: 20, bigEndian: isBigEndian)
        guard ncmdsU32 <= maxLoadCommands else {
            return nil
        }

        let (declaredEnd, endOverflow) = UInt64(headerSize).addingReportingOverflow(UInt64(sizeOfCmdsU32))
        guard !endOverflow else {
            return nil
        }

        var cmdOffset = UInt64(headerSize)
        let dataCount = UInt64(data.count)
        let cmdEnd = sizeOfCmdsU32 > 0 ? min(dataCount, declaredEnd) : dataCount

        var hasEnc = false
        var cryptId: UInt32 = 0

        for _ in 0..<Int(ncmdsU32) {
            let (hdrEnd, ov1) = cmdOffset.addingReportingOverflow(8)
            if ov1 || hdrEnd > cmdEnd {
                return (hasEnc && cryptId != 0)
                    ? SliceInfo(cpuType: cpuType, hasEncryptionInfo: true, cryptId: cryptId)
                    : nil
            }
            let cmd = readUInt32(data, at: Int(cmdOffset), bigEndian: isBigEndian)
            let cmdSizeU64 = UInt64(readUInt32(data, at: Int(cmdOffset + 4), bigEndian: isBigEndian))
            let (nextOffset, ov2) = cmdOffset.addingReportingOverflow(cmdSizeU64)
            if cmdSizeU64 < 8 || ov2 || nextOffset > cmdEnd {
                return (hasEnc && cryptId != 0)
                    ? SliceInfo(cpuType: cpuType, hasEncryptionInfo: true, cryptId: cryptId)
                    : nil
            }

            if (cmd == lcEncryptionInfo && cmdSizeU64 >= 20) ||
                (cmd == lcEncryptionInfo64 && cmdSizeU64 >= 24) {
                hasEnc = true
                let currentCryptId = readUInt32(data, at: Int(cmdOffset + 16), bigEndian: isBigEndian)
                if currentCryptId != 0 {
                    cryptId = currentCryptId
                }
            }
            cmdOffset = nextOffset
        }

        return SliceInfo(cpuType: cpuType, hasEncryptionInfo: hasEnc, cryptId: cryptId)
    }

    private static func isThinMachOMagic(_ magicBe: UInt32) -> Bool {
        magicBe == mhMagic || magicBe == mhCigam || magicBe == mhMagic64 || magicBe == mhCigam64
    }

    private static func isFatMagic(_ magicBe: UInt32) -> Bool {
        magicBe == fatMagic || magicBe == fatCigam || magicBe == fatMagic64 || magicBe == fatCigam64
    }

    // MARK: - Low-level Byte Helpers

    private static func readBytes(from handle: FileHandle, offset: UInt64, count: Int) -> Data? {
        guard count >= 0 else { return nil }
        if count == 0 { return Data() }
        do {
            try handle.seek(toOffset: offset)
            return try handle.read(upToCount: count)
        } catch {
            return nil
        }
    }

    private static func readUInt16LE(_ data: Data, at offset: Int) -> UInt16 {
        let idx = data.startIndex + offset
        return UInt16(data[idx]) | (UInt16(data[idx + 1]) << 8)
    }

    private static func readUInt32LE(_ data: Data, at offset: Int) -> UInt32 {
        let idx = data.startIndex + offset
        return UInt32(data[idx])
            | (UInt32(data[idx + 1]) << 8)
            | (UInt32(data[idx + 2]) << 16)
            | (UInt32(data[idx + 3]) << 24)
    }

    private static func readUInt32BE(_ data: Data, at offset: Int) -> UInt32 {
        let idx = data.startIndex + offset
        return (UInt32(data[idx]) << 24)
            | (UInt32(data[idx + 1]) << 16)
            | (UInt32(data[idx + 2]) << 8)
            | UInt32(data[idx + 3])
    }

    private static func readUInt32(_ data: Data, at offset: Int, bigEndian: Bool) -> UInt32 {
        bigEndian ? readUInt32BE(data, at: offset) : readUInt32LE(data, at: offset)
    }

    private static func readUInt64LE(_ data: Data, at offset: Int) -> UInt64 {
        let lo = UInt64(readUInt32LE(data, at: offset))
        let hi = UInt64(readUInt32LE(data, at: offset + 4))
        return lo | (hi << 32)
    }

    private static func readUInt64BE(_ data: Data, at offset: Int) -> UInt64 {
        let hi = UInt64(readUInt32BE(data, at: offset))
        let lo = UInt64(readUInt32BE(data, at: offset + 4))
        return (hi << 32) | lo
    }

    private static func readUInt64(_ data: Data, at offset: Int, bigEndian: Bool) -> UInt64 {
        bigEndian ? readUInt64BE(data, at: offset) : readUInt64LE(data, at: offset)
    }
}
