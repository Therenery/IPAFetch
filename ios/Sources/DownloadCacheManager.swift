import Foundation

enum DownloadCacheManager {
    static let subdirectoryName = "ipafetch_downloads"
    static let defaultMaxAgeSeconds: TimeInterval = 24 * 60 * 60
    static let defaultMaxFileCount = 3

    static var downloadsDirectory: URL {
        FileManager.default.temporaryDirectory.appendingPathComponent(
            subdirectoryName,
            isDirectory: true
        )
    }

    @discardableResult
    static func ensureDirectory() -> URL {
        let dir = downloadsDirectory
        if !FileManager.default.fileExists(atPath: dir.path) {
            try? FileManager.default.createDirectory(
                at: dir,
                withIntermediateDirectories: true,
                attributes: nil
            )
        }
        return dir
    }

    static func pruneOldDownloads(
        maxAgeSeconds: TimeInterval = defaultMaxAgeSeconds,
        maxFileCount: Int = defaultMaxFileCount
    ) {
        let fileManager = FileManager.default
        let dir = downloadsDirectory
        guard fileManager.fileExists(atPath: dir.path) else {
            return
        }

        let keys: [URLResourceKey] = [
            .isRegularFileKey,
            .contentModificationDateKey,
            .creationDateKey,
        ]
        guard let items = try? fileManager.contentsOfDirectory(
            at: dir,
            includingPropertiesForKeys: keys,
            options: [.skipsHiddenFiles]
        ) else {
            return
        }

        let now = Date()
        var validFiles: [(url: URL, date: Date)] = []

        for url in items {
            guard let values = try? url.resourceValues(forKeys: Set(keys)),
                  values.isRegularFile == true else {
                continue
            }
            let modified = values.contentModificationDate ?? values.creationDate ?? Date.distantPast
            if maxAgeSeconds >= 0 && now.timeIntervalSince(modified) > maxAgeSeconds {
                removeFile(at: url)
                continue
            }
            validFiles.append((url: url, date: modified))
        }

        validFiles.sort { $0.date > $1.date }
        let safeLimit = max(0, maxFileCount)
        if validFiles.count > safeLimit {
            for entry in validFiles.dropFirst(safeLimit) {
                removeFile(at: entry.url)
            }
        }
    }

    static func removeFile(at url: URL) {
        try? FileManager.default.removeItem(at: url)
    }

    static func isPackageFilename(_ name: String) -> Bool {
        let ext = (name as NSString).pathExtension.lowercased()
        return ext == "ipa" || ext == "tipa"
    }

    static func sanitizeFilename(
        _ rawName: String,
        sourceURL: URL? = nil
    ) -> String {
        let component = (rawName as NSString).lastPathComponent
            .trimmingCharacters(in: .whitespacesAndNewlines)

        let baseCandidate: String
        if component.isEmpty || component == "." || component == ".." {
            baseCandidate = "app.ipa"
        } else {
            baseCandidate = component
        }

        let lower = baseCandidate.lowercased()
        let isBlobSource = sourceURL?.scheme?.lowercased() == "blob"
        if lower.hasSuffix(".json") || isBlobSource {
            return baseCandidate
        }

        if lower.hasSuffix(".ipa") || lower.hasSuffix(".tipa") {
            return baseCandidate
        }

        let preferredExt = sourceURL?.pathExtension.lowercased() == "tipa" ? "tipa" : "ipa"
        if lower.hasSuffix(".zip") {
            let stem = String(baseCandidate.dropLast(4)).trimmingCharacters(in: .whitespacesAndNewlines)
            if stem.isEmpty || stem == "." || stem == ".." {
                return "app.\(preferredExt)"
            }
            return "\(stem).\(preferredExt)"
        }

        return "\(baseCandidate).\(preferredExt)"
    }

    static func makeDestination(
        suggestedFilename: String,
        sourceURL: URL?
    ) -> (url: URL, filename: String) {
        // 预先回收旧缓存，确保新文件写入后总量不超过 3 个上限
        pruneOldDownloads(maxFileCount: max(0, defaultMaxFileCount - 1))

        let dir = ensureDirectory()
        let safeName = sanitizeFilename(suggestedFilename, sourceURL: sourceURL)
        let destination = dir.appendingPathComponent(safeName)

        if FileManager.default.fileExists(atPath: destination.path) {
            removeFile(at: destination)
        }

        return (url: destination, filename: safeName)
    }
}
