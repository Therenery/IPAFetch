import SwiftUI

struct DownloadBannerState: Equatable {
    enum Phase: Equatable {
        case downloading
        case saved
        case failed
    }

    let phase: Phase
    let filename: String
    let progress: Int
    let message: String?
}

@main
struct IPAFetchApp: App {
    static let defaultServerURL = "https://therenery.github.io/IPAFetch/"
    static let surfaceDark = Color(red: 9.0 / 255.0, green: 9.0 / 255.0, blue: 11.0 / 255.0)

    @AppStorage("ipafetch_server_url") private var serverURL: String = IPAFetchApp.defaultServerURL
    @State private var showSettings = false
    @State private var draftURL = ""
    @State private var reloadTrigger = 0
    @State private var downloadBanner: DownloadBannerState?
    @State private var dismissWorkItem: DispatchWorkItem?
    @State private var pendingDeepLink: String?
    @State private var deepLinkSeq = 0

    init() {
        DispatchQueue.global(qos: .utility).async {
            DownloadCacheManager.pruneOldDownloads()
        }
    }

    var body: some Scene {
        WindowGroup {
            ZStack(alignment: .top) {
                Self.surfaceDark
                    .ignoresSafeArea(.all)

                WebViewContainer(
                    urlString: serverURL,
                    reloadTrigger: reloadTrigger,
                    pendingDeepLink: pendingDeepLink,
                    deepLinkSeq: deepLinkSeq,
                    onDeepLinkDispatched: {
                        pendingDeepLink = nil
                    },
                    onOpenSettings: {
                        draftURL = serverURL
                        showSettings = true
                    },
                    onDownloadBanner: { banner in
                        updateBanner(banner)
                    }
                )
                .ignoresSafeArea(.all)

                if let banner = downloadBanner {
                    DownloadBannerView(banner: banner) {
                        downloadBanner = nil
                    }
                    .padding(.horizontal, 12)
                    .padding(.top, 8)
                    .transition(.move(edge: .top).combined(with: .opacity))
                }
            }
            .animation(.easeInOut(duration: 0.2), value: downloadBanner)
            .preferredColorScheme(.dark)
            .onOpenURL { url in
                guard url.scheme?.lowercased() == "ipafetch" else { return }
                pendingDeepLink = url.absoluteString
                deepLinkSeq &+= 1
            }
            .sheet(isPresented: $showSettings) {
                SettingsSheet(
                    draftURL: $draftURL,
                    defaultURL: Self.defaultServerURL,
                    onSave: { normalized in
                        serverURL = normalized
                        reloadTrigger &+= 1
                        showSettings = false
                    },
                    onReload: {
                        reloadTrigger &+= 1
                        showSettings = false
                    }
                )
            }
        }
    }

    private func updateBanner(_ banner: DownloadBannerState?) {
        dismissWorkItem?.cancel()
        dismissWorkItem = nil
        downloadBanner = banner

        guard let banner, banner.phase != .downloading else {
            return
        }

        let workItem = DispatchWorkItem {
            downloadBanner = nil
        }
        dismissWorkItem = workItem
        DispatchQueue.main.asyncAfter(deadline: .now() + 4.0, execute: workItem)
    }
}

private struct DownloadBannerView: View {
    let banner: DownloadBannerState
    let onDismiss: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 8) {
                Image(systemName: iconName)
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(accentColor)

                VStack(alignment: .leading, spacing: 2) {
                    Text(titleText)
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(Color.white)
                        .lineLimit(1)

                    if let message = banner.message, !message.isEmpty {
                        Text(message)
                            .font(.caption2)
                            .foregroundStyle(Color.white.opacity(0.75))
                            .lineLimit(2)
                    }
                }

                Spacer(minLength: 4)

                if banner.phase == .downloading {
                    Text("\(banner.progress)%")
                        .font(.caption.monospacedDigit().weight(.semibold))
                        .foregroundStyle(accentColor)
                } else {
                    Button(action: onDismiss) {
                        Image(systemName: "xmark")
                            .font(.caption2.weight(.bold))
                            .foregroundStyle(Color.white.opacity(0.7))
                            .padding(4)
                    }
                }
            }

            if banner.phase == .downloading {
                ProgressView(value: Double(banner.progress), total: 100.0)
                    .tint(accentColor)
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .background(Color(red: 24.0 / 255.0, green: 24.0 / 255.0, blue: 27.0 / 255.0).opacity(0.96))
        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .stroke(accentColor.opacity(0.35), lineWidth: 1)
        )
        .shadow(color: Color.black.opacity(0.35), radius: 10, x: 0, y: 4)
    }

    private var iconName: String {
        switch banner.phase {
        case .downloading:
            return "arrow.down.circle.fill"
        case .saved:
            return "checkmark.circle.fill"
        case .failed:
            return "exclamationmark.triangle.fill"
        }
    }

    private var accentColor: Color {
        switch banner.phase {
        case .downloading:
            return Color(red: 96.0 / 255.0, green: 165.0 / 255.0, blue: 250.0 / 255.0)
        case .saved:
            return Color(red: 52.0 / 255.0, green: 211.0 / 255.0, blue: 153.0 / 255.0)
        case .failed:
            return Color(red: 248.0 / 255.0, green: 113.0 / 255.0, blue: 113.0 / 255.0)
        }
    }

    private var titleText: String {
        switch banner.phase {
        case .downloading:
            return "正在下载 \(banner.filename)"
        case .saved:
            return "已保存 \(banner.filename)"
        case .failed:
            return "下载失败 \(banner.filename)"
        }
    }
}

private struct SettingsSheet: View {
    @Environment(\.dismiss) private var dismiss
    @Binding var draftURL: String

    let defaultURL: String
    let onSave: (String) -> Void
    let onReload: () -> Void

    @State private var validationError: String?

    private var versionLabel: String {
        let info = Bundle.main.infoDictionary
        let shortVersion = info?["CFBundleShortVersionString"] as? String ?? "0.6.1"
        let buildVersion = info?["CFBundleVersion"] as? String ?? "12"
        return "\(shortVersion) 构建 \(buildVersion)"
    }

    var body: some View {
        NavigationView {
            Form {
                Section {
                    TextField("https://therenery.github.io/IPAFetch/", text: $draftURL)
                        .keyboardType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled(true)
                        .submitLabel(.go)
                        .onSubmit {
                            saveAndLoad()
                        }

                    if let validationError {
                        Text(validationError)
                            .font(.footnote)
                            .foregroundStyle(Color.red)
                    }
                } header: {
                    Text("服务地址")
                } footer: {
                    Text("支持线上站点、局域网地址或自建服务，需以 http:// 或 https:// 开头。")
                }

                Section {
                    Button {
                        saveAndLoad()
                    } label: {
                        Text("保存并加载")
                    }

                    Button {
                        draftURL = defaultURL
                        validationError = nil
                    } label: {
                        Text("恢复默认地址")
                    }

                    Button {
                        onReload()
                    } label: {
                        Text("刷新当前页面")
                    }
                }

                Section("版本信息") {
                    HStack {
                        Text("IPAFetch")
                        Spacer()
                        Text(versionLabel)
                            .foregroundStyle(.secondary)
                    }
                }
            }
            .navigationTitle("设置")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") {
                        dismiss()
                    }
                }
            }
        }
        .navigationViewStyle(.stack)
    }

    private func saveAndLoad() {
        let trimmed = draftURL.trimmingCharacters(in: .whitespacesAndNewlines)
        guard
            let components = URLComponents(string: trimmed),
            let scheme = components.scheme?.lowercased(),
            scheme == "http" || scheme == "https",
            let host = components.host,
            !host.isEmpty,
            components.url != nil
        else {
            validationError = "请输入完整的 http 或 https 服务地址。"
            return
        }

        validationError = nil
        onSave(trimmed)
    }
}
