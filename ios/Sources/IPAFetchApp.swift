import SwiftUI

@main
struct IPAFetchApp: App {
    static let defaultServerURL = "https://therenery.github.io/IPAFetch/"

    @AppStorage("ipafetch_server_url") private var serverURL: String = IPAFetchApp.defaultServerURL
    @State private var showSettings = false
    @State private var draftURL = ""
    @State private var reloadTrigger = 0

    var body: some Scene {
        WindowGroup {
            ZStack(alignment: .topTrailing) {
                Color(uiColor: .systemBackground)
                    .ignoresSafeArea()

                WebViewContainer(
                    urlString: serverURL,
                    reloadTrigger: reloadTrigger
                )
                .ignoresSafeArea()

                Button {
                    draftURL = serverURL
                    showSettings = true
                } label: {
                    Image(systemName: "gearshape.fill")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(Color.primary.opacity(0.75))
                        .frame(width: 30, height: 30)
                        .background(.ultraThinMaterial, in: Circle())
                        .overlay(
                            Circle()
                                .strokeBorder(Color.primary.opacity(0.12), lineWidth: 0.5)
                        )
                        .shadow(color: Color.black.opacity(0.12), radius: 4, x: 0, y: 1)
                }
                .accessibilityLabel("设置")
                .padding(.top, 2)
                .padding(.trailing, 8)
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
        let shortVersion = info?["CFBundleShortVersionString"] as? String ?? "0.5.1"
        let buildVersion = info?["CFBundleVersion"] as? String ?? "6"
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
