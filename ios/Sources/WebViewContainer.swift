import SwiftUI
import UIKit
import WebKit

final class SafeAreaAwareWebView: WKWebView {
    var onSafeAreaChange: (() -> Void)?

    override func safeAreaInsetsDidChange() {
        super.safeAreaInsetsDidChange()
        onSafeAreaChange?()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        onSafeAreaChange?()
    }
}

struct WebViewContainer: UIViewRepresentable {
    static let messageHandlerName = "ipafetch"

    let urlString: String
    let reloadTrigger: Int
    var pendingDeepLink: String? = nil
    var deepLinkSeq: Int = 0
    var onDeepLinkDispatched: (() -> Void)? = nil
    var onOpenSettings: (() -> Void)? = nil
    var onDownloadBanner: ((DownloadBannerState?) -> Void)? = nil

    func makeCoordinator() -> Coordinator {
        Coordinator(
            configuredServerURLString: urlString,
            onOpenSettings: onOpenSettings,
            onDownloadBanner: onDownloadBanner,
            onDeepLinkDispatched: onDeepLinkDispatched
        )
    }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.allowsInlineMediaPlayback = true
        configuration.defaultWebpagePreferences.allowsContentJavaScript = true

        let weakHandler = WeakScriptMessageHandler(delegate: context.coordinator)
        configuration.userContentController.add(weakHandler, name: Self.messageHandlerName)

        let webView = SafeAreaAwareWebView(frame: .zero, configuration: configuration)
        let surfaceDark = UIColor(red: 9.0 / 255.0, green: 9.0 / 255.0, blue: 11.0 / 255.0, alpha: 1.0)
        webView.isOpaque = false
        webView.backgroundColor = surfaceDark
        webView.scrollView.backgroundColor = surfaceDark
        if #available(iOS 15.0, *) {
            webView.underPageBackgroundColor = surfaceDark
        }
        webView.navigationDelegate = context.coordinator
        webView.uiDelegate = context.coordinator
        webView.allowsBackForwardNavigationGestures = true
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.scrollView.bounces = false
        webView.onSafeAreaChange = { [weak coordinator = context.coordinator, weak webView] in
            guard let coordinator, let webView else { return }
            coordinator.injectSafeAreaInsets(into: webView)
        }

        context.coordinator.webView = webView
        context.coordinator.configuredServerURLString = urlString
        context.coordinator.lastLoadedURLString = urlString
        context.coordinator.lastReloadTrigger = reloadTrigger
        loadURL(urlString, in: webView)

        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {
        context.coordinator.webView = uiView
        context.coordinator.configuredServerURLString = urlString
        context.coordinator.onOpenSettings = onOpenSettings
        context.coordinator.onDownloadBanner = onDownloadBanner
        context.coordinator.onDeepLinkDispatched = onDeepLinkDispatched
        context.coordinator.injectSafeAreaInsets(into: uiView)

        if let link = pendingDeepLink, deepLinkSeq != context.coordinator.lastDeepLinkSeq {
            context.coordinator.lastDeepLinkSeq = deepLinkSeq
            context.coordinator.queueDeepLink(link, into: uiView)
        }

        if context.coordinator.lastLoadedURLString != urlString {
            context.coordinator.lastLoadedURLString = urlString
            context.coordinator.lastReloadTrigger = reloadTrigger
            loadURL(urlString, in: uiView)
            return
        }

        if context.coordinator.lastReloadTrigger != reloadTrigger {
            context.coordinator.lastReloadTrigger = reloadTrigger
            if uiView.url != nil {
                uiView.reload()
            } else {
                loadURL(urlString, in: uiView)
            }
        }
    }

    static func dismantleUIView(_ uiView: WKWebView, coordinator: Coordinator) {
        uiView.configuration.userContentController.removeScriptMessageHandler(
            forName: Self.messageHandlerName
        )
        uiView.navigationDelegate = nil
        uiView.uiDelegate = nil
        coordinator.cleanupObservations()
    }

    private func loadURL(_ rawString: String, in webView: WKWebView) {
        let trimmed = rawString.trimmingCharacters(in: .whitespacesAndNewlines)
        guard
            let url = URL(string: trimmed),
            let scheme = url.scheme?.lowercased(),
            scheme == "http" || scheme == "https"
        else {
            return
        }

        webView.load(URLRequest(url: url))
    }

    private struct DownloadMeta {
        let destination: URL
        let filename: String
        let sourceURL: String
    }

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate, WKScriptMessageHandler {
        weak var webView: WKWebView?
        var configuredServerURLString: String
        var lastLoadedURLString: String?
        var lastReloadTrigger: Int = 0
        var lastDeepLinkSeq: Int = 0
        var onOpenSettings: (() -> Void)?
        var onDownloadBanner: ((DownloadBannerState?) -> Void)?
        var onDeepLinkDispatched: (() -> Void)?

        private var pendingDeepLink: String?
        private var pageLoaded = false
        private var downloadMetas: [ObjectIdentifier: DownloadMeta] = [:]
        private var progressObservations: [ObjectIdentifier: NSKeyValueObservation] = [:]
        private var lastReportedPercent: [ObjectIdentifier: Int] = [:]
        private var lastInjectedInsets: UIEdgeInsets?

        init(
            configuredServerURLString: String,
            onOpenSettings: (() -> Void)? = nil,
            onDownloadBanner: ((DownloadBannerState?) -> Void)? = nil,
            onDeepLinkDispatched: (() -> Void)? = nil
        ) {
            self.configuredServerURLString = configuredServerURLString
            self.onOpenSettings = onOpenSettings
            self.onDownloadBanner = onDownloadBanner
            self.onDeepLinkDispatched = onDeepLinkDispatched
            super.init()
        }

        func queueDeepLink(_ rawURL: String, into webView: WKWebView) {
            pendingDeepLink = rawURL
            if pageLoaded {
                dispatchPendingDeepLink(into: webView)
            }
        }

        func dispatchPendingDeepLink(into webView: WKWebView) {
            guard let link = pendingDeepLink else { return }
            guard let currentURL = webView.url, isSameOriginURL(currentURL) else {
                NSLog("[IPAFetch] Blocked deep link dispatch on non-same-origin page")
                return
            }
            guard
                let data = try? JSONSerialization.data(withJSONObject: [link]),
                let arrJson = String(data: data, encoding: .utf8)
            else {
                return
            }
            let script = """
            (function(){
              var link = (\(arrJson))[0];
              window.__IPAFETCH_PENDING_DEEPLINK__ = link;
              window.dispatchEvent(new CustomEvent('ipafetch-deeplink', { detail: link }));
            })();
            """
            DispatchQueue.main.async { [weak self] in
                guard let self, let activeURL = webView.url, self.isSameOriginURL(activeURL) else {
                    return
                }
                self.pendingDeepLink = nil
                webView.evaluateJavaScript(script, completionHandler: nil)
                self.onDeepLinkDispatched?()
            }
        }

        func injectSafeAreaInsets(into webView: WKWebView, force: Bool = false) {
            let activeWindow = webView.window ?? UIApplication.shared.connectedScenes
                .compactMap { $0 as? UIWindowScene }
                .first { $0.activationState == .foregroundActive }?
                .windows.first { $0.isKeyWindow }
            let insets = activeWindow?.safeAreaInsets ?? webView.safeAreaInsets
            if !force, let prev = lastInjectedInsets,
               abs(prev.top - insets.top) < 0.5,
               abs(prev.bottom - insets.bottom) < 0.5,
               abs(prev.left - insets.left) < 0.5,
               abs(prev.right - insets.right) < 0.5 {
                return
            }
            lastInjectedInsets = insets
            let top = Int(insets.top.rounded())
            let bottom = Int(insets.bottom.rounded())
            let left = Int(insets.left.rounded())
            let right = Int(insets.right.rounded())
            let script = """
            (function(){
              var s = document.documentElement && document.documentElement.style;
              if (!s) return;
              s.setProperty('--safe-top', '\(top)px');
              s.setProperty('--safe-bottom', '\(bottom)px');
              s.setProperty('--safe-left', '\(left)px');
              s.setProperty('--safe-right', '\(right)px');
            })();
            """
            DispatchQueue.main.async {
                webView.evaluateJavaScript(script, completionHandler: nil)
            }
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            pageLoaded = true
            injectSafeAreaInsets(into: webView, force: true)
            dispatchPendingDeepLink(into: webView)
        }

        func cleanupObservations() {
            for (_, observation) in progressObservations {
                observation.invalidate()
            }
            progressObservations.removeAll()
            lastReportedPercent.removeAll()
            downloadMetas.removeAll()
        }

        private static let allowedExternalSchemes: Set<String> = [
            "ipafetch",
            "idroid",
            "altstore",
            "sidestore",
            "tg",
            "apple-magnifier",
        ]

        private func isSameOriginURL(_ url: URL) -> Bool {
            let trimmed = configuredServerURLString.trimmingCharacters(in: .whitespacesAndNewlines)
            guard
                let expected = URLComponents(string: trimmed),
                let expectedScheme = expected.scheme?.lowercased(),
                expectedScheme == "http" || expectedScheme == "https",
                let expectedHost = expected.host?.lowercased(),
                !expectedHost.isEmpty,
                let targetScheme = url.scheme?.lowercased(),
                targetScheme == "http" || targetScheme == "https",
                let targetHost = url.host?.lowercased(),
                !targetHost.isEmpty
            else {
                return false
            }
            let expectedPort = expected.port ?? (expectedScheme == "https" ? 443 : 80)
            let targetPort = url.port ?? (targetScheme == "https" ? 443 : 80)
            return targetScheme == expectedScheme && targetHost == expectedHost && targetPort == expectedPort
        }

        private func isAllowedOrigin(_ origin: WKSecurityOrigin) -> Bool {
            let trimmed = configuredServerURLString.trimmingCharacters(in: .whitespacesAndNewlines)
            guard
                let components = URLComponents(string: trimmed),
                let expectedScheme = components.scheme?.lowercased(),
                expectedScheme == "http" || expectedScheme == "https",
                let expectedHost = components.host?.lowercased(),
                !expectedHost.isEmpty
            else {
                return false
            }

            let expectedPort = components.port ?? (expectedScheme == "https" ? 443 : 80)
            let originProto = origin.protocol.lowercased()
            let originHost = origin.host.lowercased()
            guard originProto == "http" || originProto == "https", !originHost.isEmpty else {
                return false
            }
            let originPort = origin.port == 0 ? (originProto == "https" ? 443 : 80) : origin.port
            return originProto == expectedScheme && originHost == expectedHost && originPort == expectedPort
        }

        func userContentController(
            _ userContentController: WKUserContentController,
            didReceive message: WKScriptMessage
        ) {
            guard message.name == WebViewContainer.messageHandlerName else {
                return
            }

            guard message.frameInfo.isMainFrame else {
                NSLog("[IPAFetch] Blocked subframe WKScriptMessage")
                return
            }

            let origin = message.frameInfo.securityOrigin
            guard isAllowedOrigin(origin) else {
                NSLog(
                    "[IPAFetch] Blocked cross-origin WKScriptMessage from %@://%@:%ld",
                    origin.protocol,
                    origin.host,
                    origin.port
                )
                if let payload = message.body as? [String: Any],
                   let action = payload["action"] as? String,
                   action == "fetchText",
                   let requestId = payload["requestId"] as? String {
                    emitNativeFetchCallback(
                        requestId: requestId,
                        ok: false,
                        payload: "非同源页面禁止调用原生请求"
                    )
                }
                return
            }

            if let textAction = message.body as? String, textAction == "openSettings" {
                DispatchQueue.main.async { [weak self] in
                    self?.onOpenSettings?()
                }
                return
            }

            if let payload = message.body as? [String: Any],
               let action = payload["action"] as? String {
                if action == "openSettings" {
                    DispatchQueue.main.async { [weak self] in
                        self?.onOpenSettings?()
                    }
                    return
                }
                if action == "openURL",
                   let rawURL = payload["url"] as? String,
                   let url = URL(string: rawURL),
                   let scheme = url.scheme?.lowercased(),
                   scheme == "http" || scheme == "https" {
                    openExternalURL(url)
                    return
                }
                if action == "fetchText",
                   let requestId = payload["requestId"] as? String,
                   let rawURL = payload["url"] as? String {
                    performNativeFetchText(requestId: requestId, rawURL: rawURL)
                    return
                }
            }
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
        ) {
            guard let url = navigationAction.request.url else {
                decisionHandler(.allow)
                return
            }

            let scheme = url.scheme?.lowercased() ?? ""
            let isMainFrame = navigationAction.targetFrame?.isMainFrame ?? true

            if scheme.isEmpty || scheme == "about" || scheme == "blob" {
                decisionHandler(.allow)
                return
            }

            if scheme == "data" || scheme == "javascript" {
                decisionHandler(.cancel)
                return
            }

            // 仅主框架允许唤起白名单内的外部协议，覆盖 ipafetch、idroid、altstore、sidestore、tg 与 apple-magnifier
            if scheme != "http" && scheme != "https" {
                if isMainFrame && Self.allowedExternalSchemes.contains(scheme) {
                    openExternalURL(url)
                } else {
                    NSLog("[IPAFetch] Blocked external scheme: %@ isMainFrame=%d", scheme, isMainFrame ? 1 : 0)
                }
                decisionHandler(.cancel)
                return
            }

            // Telegram 网页链接仅允许主框架交由系统打开
            if isTelegramWebURL(url) {
                if isMainFrame {
                    openExternalURL(url)
                }
                decisionHandler(.cancel)
                return
            }

            if navigationAction.shouldPerformDownload || isPackageFile(url: url) {
                decisionHandler(.download)
                return
            }

            if isMainFrame && !isSameOriginURL(url) && !isGithubStaticPackageURL(url) {
                openExternalURL(url)
                decisionHandler(.cancel)
                return
            }

            decisionHandler(.allow)
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationResponse: WKNavigationResponse,
            decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void
        ) {
            let response = navigationResponse.response
            let suggestedName = response.suggestedFilename?.lowercased() ?? ""
            let isPackageName = suggestedName.hasSuffix(".ipa") || suggestedName.hasSuffix(".tipa")

            if !navigationResponse.canShowMIMEType || isPackageName {
                decisionHandler(.download)
                return
            }

            if let url = response.url, isPackageFile(url: url) {
                decisionHandler(.download)
                return
            }

            decisionHandler(.allow)
        }

        func webView(
            _ webView: WKWebView,
            navigationAction: WKNavigationAction,
            didBecome download: WKDownload
        ) {
            attachDownload(download)
        }

        func webView(
            _ webView: WKWebView,
            navigationResponse: WKNavigationResponse,
            didBecome download: WKDownload
        ) {
            attachDownload(download)
        }

        func webView(
            _ webView: WKWebView,
            createWebViewWith configuration: WKWebViewConfiguration,
            for navigationAction: WKNavigationAction,
            windowFeatures: WKWindowFeatures
        ) -> WKWebView? {
            if navigationAction.targetFrame == nil, let url = navigationAction.request.url {
                let scheme = url.scheme?.lowercased() ?? ""
                if scheme.isEmpty || scheme == "javascript" || scheme == "data" || scheme == "blob" || scheme == "about" {
                    return nil
                }
                if scheme != "http" && scheme != "https" {
                    if Self.allowedExternalSchemes.contains(scheme) {
                        openExternalURL(url)
                    } else {
                        NSLog("[IPAFetch] Blocked popup external scheme: %@", scheme)
                    }
                    return nil
                }
                if isTelegramWebURL(url) || !isSameOriginURL(url) {
                    openExternalURL(url)
                    return nil
                }
                webView.load(navigationAction.request)
            }
            return nil
        }

        func download(
            _ download: WKDownload,
            willPerformHTTPRedirection response: HTTPURLResponse,
            newRequest request: URLRequest,
            decisionHandler: @escaping (WKDownload.RedirectPolicy) -> Void
        ) {
            decisionHandler(.allow)
        }

        func download(
            _ download: WKDownload,
            decideDestinationUsing response: URLResponse,
            suggestedFilename: String,
            completionHandler: @escaping (URL?) -> Void
        ) {
            let key = ObjectIdentifier(download)
            let sourceURLObj = download.originalRequest?.url ?? response.url
            let target = DownloadCacheManager.makeDestination(
                suggestedFilename: suggestedFilename,
                sourceURL: sourceURLObj
            )
            let safeName = target.filename
            let destination = target.url

            let sourceURL = sourceURLObj?.absoluteString ?? ""
            downloadMetas[key] = DownloadMeta(
                destination: destination,
                filename: safeName,
                sourceURL: sourceURL
            )
            lastReportedPercent[key] = 0

            notifyDownloadProgress(
                status: "progress",
                progress: 0,
                filename: safeName,
                url: sourceURL,
                message: nil
            )
            DispatchQueue.main.async { [weak self] in
                self?.onDownloadBanner?(
                    DownloadBannerState(
                        phase: .downloading,
                        filename: safeName,
                        progress: 0,
                        message: "正在连接下载源"
                    )
                )
            }

            completionHandler(destination)
        }

        func downloadDidFinish(_ download: WKDownload) {
            let key = ObjectIdentifier(download)
            progressObservations.removeValue(forKey: key)?.invalidate()
            lastReportedPercent.removeValue(forKey: key)

            guard let meta = downloadMetas.removeValue(forKey: key) else {
                return
            }

            notifyDownloadProgress(
                status: "done",
                progress: 100,
                filename: meta.filename,
                url: meta.sourceURL,
                message: nil
            )

            guard DownloadCacheManager.isPackageFilename(meta.filename) else {
                DispatchQueue.main.async { [weak self] in
                    self?.onDownloadBanner?(
                        DownloadBannerState(
                            phase: .saved,
                            filename: meta.filename,
                            progress: 100,
                            message: "已准备就绪，请选择保存或分享位置"
                        )
                    )
                    self?.presentShareSheet(for: meta.destination)
                }
                return
            }

            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                let report = IpaPackageInspector.inspect(fileURL: meta.destination)
                DispatchQueue.main.async { [weak self] in
                    guard let self else { return }
                    switch report.status {
                    case .encrypted:
                        self.onDownloadBanner?(
                            DownloadBannerState(
                                phase: .saved,
                                filename: meta.filename,
                                progress: 100,
                                message: "检测到 FairPlay 加密包，请确认是否继续"
                            )
                        )
                        self.presentDrmWarningAlert(
                            title: "检测到 FairPlay 加密包",
                            message: "该安装包仍带有苹果官方 DRM 加密，cryptid 非 0，在 iDroid 或常规侧载环境中无法直接运行，建议更换已脱壳版本。",
                            fileURL: meta.destination,
                            filename: meta.filename,
                            report: report
                        )
                    case .unsupported32Bit:
                        self.onDownloadBanner?(
                            DownloadBannerState(
                                phase: .saved,
                                filename: meta.filename,
                                progress: 100,
                                message: "检测到 32 位应用，请确认是否继续"
                            )
                        )
                        self.presentDrmWarningAlert(
                            title: "检测到远古 32 位应用",
                            message: "该安装包不包含 64 位 ARM64 架构，无法在现代 iOS 或 iDroid 环境中运行。",
                            fileURL: meta.destination,
                            filename: meta.filename,
                            report: report
                        )
                    case .decrypted:
                        self.onDownloadBanner?(
                            DownloadBannerState(
                                phase: .saved,
                                filename: meta.filename,
                                progress: 100,
                                message: "已通过明文校验，请选择 iDroid 或其他工具安装"
                            )
                        )
                        self.emitLocalInstallCallback(filename: meta.filename, report: report)
                        self.presentShareSheet(for: meta.destination)
                    case .unknown:
                        self.onDownloadBanner?(
                            DownloadBannerState(
                                phase: .saved,
                                filename: meta.filename,
                                progress: 100,
                                message: "已准备就绪，请选择保存或分享位置"
                            )
                        )
                        self.emitLocalInstallCallback(filename: meta.filename, report: report)
                        self.presentShareSheet(for: meta.destination)
                    }
                }
            }
        }

        func download(
            _ download: WKDownload,
            didFailWithError error: Error,
            resumeData: Data?
        ) {
            let key = ObjectIdentifier(download)
            progressObservations.removeValue(forKey: key)?.invalidate()
            lastReportedPercent.removeValue(forKey: key)

            let meta = downloadMetas.removeValue(forKey: key)
            if let meta {
                try? FileManager.default.removeItem(at: meta.destination)
            }

            let filename = meta?.filename ?? "app.ipa"
            let sourceURL = meta?.sourceURL ?? download.originalRequest?.url?.absoluteString ?? ""
            let errMessage = error.localizedDescription

            notifyDownloadProgress(
                status: "error",
                progress: 0,
                filename: filename,
                url: sourceURL,
                message: errMessage
            )
            DispatchQueue.main.async { [weak self] in
                self?.onDownloadBanner?(
                    DownloadBannerState(
                        phase: .failed,
                        filename: filename,
                        progress: 0,
                        message: errMessage
                    )
                )
                self?.presentErrorAlert(message: errMessage)
            }
        }

        private func attachDownload(_ download: WKDownload) {
            let key = ObjectIdentifier(download)
            download.delegate = self
            progressObservations.removeValue(forKey: key)?.invalidate()
            lastReportedPercent[key] = -1

            progressObservations[key] = download.progress.observe(\.fractionCompleted, options: [.new]) { [weak self] progress, _ in
                guard let self else { return }
                let percent = max(0, min(100, Int((progress.fractionCompleted * 100.0).rounded())))
                let prev = self.lastReportedPercent[key] ?? -1
                if percent == prev && percent < 100 {
                    return
                }
                self.lastReportedPercent[key] = percent

                let meta = self.downloadMetas[key]
                let filename = meta?.filename ?? "app.ipa"
                let sourceURL = meta?.sourceURL ?? download.originalRequest?.url?.absoluteString ?? ""

                self.notifyDownloadProgress(
                    status: "progress",
                    progress: percent,
                    filename: filename,
                    url: sourceURL,
                    message: nil
                )
                DispatchQueue.main.async { [weak self] in
                    self?.onDownloadBanner?(
                        DownloadBannerState(
                            phase: .downloading,
                            filename: filename,
                            progress: percent,
                            message: progress.localizedDescription
                        )
                    )
                }
            }
        }

        private func notifyDownloadProgress(
            status: String,
            progress: Int,
            filename: String,
            url: String,
            message: String?
        ) {
            var payload: [String: Any] = [
                "status": status,
                "progress": progress,
                "filename": filename,
                "url": url,
            ]
            if let message, !message.isEmpty {
                payload["message"] = message
            }
            guard
                let data = try? JSONSerialization.data(withJSONObject: payload),
                let jsonString = String(data: data, encoding: .utf8)
            else {
                return
            }

            let script = "window.__ipafetchNativeDownloadCallback && window.__ipafetchNativeDownloadCallback(\(jsonString));"
            DispatchQueue.main.async { [weak self] in
                self?.webView?.evaluateJavaScript(script, completionHandler: nil)
            }
        }

        private func isPackageFile(url: URL) -> Bool {
            let ext = url.pathExtension.lowercased()
            return ext == "ipa" || ext == "tipa"
        }

        private func isGithubStaticPackageURL(_ url: URL) -> Bool {
            let host = url.host?.lowercased() ?? ""
            let isGithubHost = host == "github.com" || host.hasSuffix(".github.com") || host.hasSuffix(".githubusercontent.com")
            guard isGithubHost else { return false }
            let ext = url.pathExtension.lowercased()
            return ext == "ipa" || ext == "tipa"
        }

        private func isTelegramWebURL(_ url: URL) -> Bool {
            let host = url.host?.lowercased() ?? ""
            return host == "t.me" || host == "telegram.me"
        }

        private func emitLocalInstallCallback(filename: String, report: IpaPackageReport) {
            var payload: [String: Any] = [
                "drmStatus": report.status.rawValue,
                "filename": filename,
            ]
            if let bundleId = report.bundleId, !bundleId.isEmpty {
                payload["bundleId"] = bundleId
            }
            if let version = report.version, !version.isEmpty {
                payload["version"] = version
            }
            if let appName = report.appName, !appName.isEmpty {
                payload["name"] = appName
            }
            guard
                let data = try? JSONSerialization.data(withJSONObject: payload),
                var jsonString = String(data: data, encoding: .utf8)
            else {
                return
            }
            jsonString = jsonString
                .replacingOccurrences(of: "\u{2028}", with: "\\u2028")
                .replacingOccurrences(of: "\u{2029}", with: "\\u2029")

            let script = "window.__ipafetchLocalInstallCallback && window.__ipafetchLocalInstallCallback(\(jsonString));"
            DispatchQueue.main.async { [weak self] in
                self?.webView?.evaluateJavaScript(script, completionHandler: nil)
            }
        }

        private func performNativeFetchText(requestId: String, rawURL: String) {
            let trimmed = rawURL.trimmingCharacters(in: .whitespacesAndNewlines)
            guard
                let url = URL(string: trimmed),
                let scheme = url.scheme?.lowercased(),
                scheme == "http" || scheme == "https"
            else {
                emitNativeFetchCallback(requestId: requestId, ok: false, payload: "仅支持 http:// 或 https:// 地址")
                return
            }

            let appVersion = (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String)?
                .trimmingCharacters(in: .whitespacesAndNewlines)
            let userAgentVersion = (appVersion?.isEmpty == false) ? appVersion! : "0.0.0"

            var request = URLRequest(url: url)
            request.httpMethod = "GET"
            request.timeoutInterval = 15
            request.setValue("application/json, text/plain;q=0.9, */*;q=0.8", forHTTPHeaderField: "Accept")
            request.setValue("IPAFetch-iOS/\(userAgentVersion)", forHTTPHeaderField: "User-Agent")

            let maxBytes = 10 * 1024 * 1024
            let fetcher = StreamingTextFetcher(
                request: request,
                maxBytes: maxBytes,
                maxRedirects: 5
            ) { [weak self] ok, payload in
                self?.emitNativeFetchCallback(requestId: requestId, ok: ok, payload: payload)
            }
            fetcher.start()
        }

        private func emitNativeFetchCallback(requestId: String, ok: Bool, payload: String) {
            guard
                let idData = try? JSONSerialization.data(withJSONObject: [requestId]),
                let idArr = String(data: idData, encoding: .utf8),
                let bodyData = try? JSONSerialization.data(withJSONObject: [payload]),
                let bodyArr = String(data: bodyData, encoding: .utf8)
            else {
                return
            }
            let okLiteral = ok ? "true" : "false"
            let script = """
            window.__IPAFETCH_NATIVE_FETCH_CB__ && window.__IPAFETCH_NATIVE_FETCH_CB__((\(idArr))[0], \(okLiteral), (\(bodyArr))[0]);
            """
            DispatchQueue.main.async { [weak self] in
                self?.webView?.evaluateJavaScript(script, completionHandler: nil)
            }
        }

        private func openExternalURL(_ url: URL) {
            DispatchQueue.main.async {
                UIApplication.shared.open(url, options: [:], completionHandler: nil)
            }
        }

        private func topViewController() -> UIViewController? {
            let scenes = UIApplication.shared.connectedScenes
                .compactMap { $0 as? UIWindowScene }
            let activeScene = scenes.first { $0.activationState == .foregroundActive } ?? scenes.first
            let root = activeScene?.windows.first { $0.isKeyWindow }?.rootViewController
                ?? activeScene?.windows.first?.rootViewController

            var current = root
            while let presented = current?.presentedViewController {
                current = presented
            }
            return current
        }

        private func presentShareSheet(for fileURL: URL) {
            guard let presenter = topViewController() else {
                return
            }

            let activityController = UIActivityViewController(
                activityItems: [fileURL],
                applicationActivities: nil
            )
            activityController.completionWithItemsHandler = { _, completed, _, _ in
                if !completed {
                    DownloadCacheManager.removeFile(at: fileURL)
                }
            }

            // 为 iPad 弹出层设置锚点，避免缺少源视图引发崩溃
            if let popover = activityController.popoverPresentationController {
                popover.sourceView = presenter.view
                popover.sourceRect = CGRect(
                    x: presenter.view.bounds.midX,
                    y: presenter.view.bounds.midY,
                    width: 0,
                    height: 0
                )
                popover.permittedArrowDirections = []
            }

            presenter.present(activityController, animated: true)
        }

        private func presentDrmWarningAlert(
            title: String,
            message: String,
            fileURL: URL,
            filename: String,
            report: IpaPackageReport
        ) {
            guard let presenter = topViewController() else {
                return
            }

            let alert = UIAlertController(
                title: title,
                message: message,
                preferredStyle: .alert
            )
            alert.addAction(UIAlertAction(title: "取消", style: .cancel) { _ in
                DownloadCacheManager.removeFile(at: fileURL)
            })
            alert.addAction(UIAlertAction(title: "仍然分享", style: .destructive) { [weak self] _ in
                guard let self else { return }
                self.emitLocalInstallCallback(filename: filename, report: report)
                self.presentShareSheet(for: fileURL)
            })
            presenter.present(alert, animated: true)
        }

        private func presentErrorAlert(message: String) {
            guard let presenter = topViewController() else {
                return
            }

            let alert = UIAlertController(
                title: "下载失败",
                message: message,
                preferredStyle: .alert
            )
            alert.addAction(UIAlertAction(title: "确定", style: .default))
            presenter.present(alert, animated: true)
        }
    }
}

// 弱引用转发消息处理器，避免 WKUserContentController 与 Coordinator 循环引用
private final class WeakScriptMessageHandler: NSObject, WKScriptMessageHandler {
    weak var delegate: WKScriptMessageHandler?

    init(delegate: WKScriptMessageHandler) {
        self.delegate = delegate
        super.init()
    }

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        delegate?.userContentController(userContentController, didReceive: message)
    }
}

/// 基于 URLSessionDataDelegate 的流式文本抓取器，在接收阶段实时强制 10MB 上限与重定向限制。
private final class StreamingTextFetcher: NSObject, URLSessionDataDelegate, URLSessionTaskDelegate {
    private let request: URLRequest
    private let maxBytes: Int
    private let maxRedirects: Int
    private let completion: (Bool, String) -> Void

    private var session: URLSession?
    private var dataTask: URLSessionDataTask?
    private var receivedData = Data()
    private var redirectCount = 0
    private var finished = false

    init(
        request: URLRequest,
        maxBytes: Int,
        maxRedirects: Int,
        completion: @escaping (Bool, String) -> Void
    ) {
        self.request = request
        self.maxBytes = maxBytes
        self.maxRedirects = maxRedirects
        self.completion = completion
        super.init()
    }

    func start() {
        let queue = OperationQueue()
        queue.maxConcurrentOperationCount = 1
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 15
        config.timeoutIntervalForResource = 30
        let createdSession = URLSession(configuration: config, delegate: self, delegateQueue: queue)
        let task = createdSession.dataTask(with: request)
        self.session = createdSession
        self.dataTask = task
        task.resume()
    }

    private func finish(ok: Bool, payload: String, cancelTask: Bool = false) {
        guard !finished else { return }
        finished = true
        if cancelTask {
            dataTask?.cancel()
            session?.invalidateAndCancel()
        } else {
            session?.finishTasksAndInvalidate()
        }
        dataTask = nil
        session = nil
        completion(ok, payload)
    }

    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest,
        completionHandler: @escaping (URLRequest?) -> Void
    ) {
        guard !finished else {
            completionHandler(nil)
            return
        }
        guard
            let nextURL = request.url,
            let scheme = nextURL.scheme?.lowercased(),
            scheme == "http" || scheme == "https"
        else {
            completionHandler(nil)
            finish(ok: false, payload: "重定向协议不受支持", cancelTask: true)
            return
        }
        redirectCount += 1
        if redirectCount > maxRedirects {
            completionHandler(nil)
            finish(ok: false, payload: "重定向次数过多", cancelTask: true)
            return
        }
        completionHandler(request)
    }

    func urlSession(
        _ session: URLSession,
        dataTask: URLSessionDataTask,
        didReceive response: URLResponse,
        completionHandler: @escaping (URLSession.ResponseDisposition) -> Void
    ) {
        guard !finished else {
            completionHandler(.cancel)
            return
        }
        guard let http = response as? HTTPURLResponse else {
            completionHandler(.cancel)
            finish(ok: false, payload: "无效的网络响应", cancelTask: true)
            return
        }
        guard (200...299).contains(http.statusCode) else {
            completionHandler(.cancel)
            finish(ok: false, payload: "HTTP \(http.statusCode)", cancelTask: true)
            return
        }
        if http.expectedContentLength > Int64(maxBytes) {
            completionHandler(.cancel)
            finish(ok: false, payload: "响应体积超过 10MB 上限", cancelTask: true)
            return
        }
        completionHandler(.allow)
    }

    func urlSession(
        _ session: URLSession,
        dataTask: URLSessionDataTask,
        didReceive data: Data
    ) {
        guard !finished else { return }
        if receivedData.count + data.count > maxBytes {
            finish(ok: false, payload: "响应体积超过 10MB 上限", cancelTask: true)
            return
        }
        receivedData.append(data)
    }

    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        didCompleteWithError error: Error?
    ) {
        guard !finished else { return }
        if let error {
            finish(ok: false, payload: error.localizedDescription)
            return
        }
        guard let text = String(data: receivedData, encoding: .utf8) ?? String(data: receivedData, encoding: .isoLatin1) else {
            finish(ok: false, payload: "文本解码失败")
            return
        }
        finish(ok: true, payload: text)
    }
}
