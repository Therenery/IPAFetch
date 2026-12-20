import SwiftUI
import UIKit
import WebKit

struct WebViewContainer: UIViewRepresentable {
    static let messageHandlerName = "ipafetch"

    let urlString: String
    let reloadTrigger: Int
    var onOpenSettings: (() -> Void)? = nil

    func makeCoordinator() -> Coordinator {
        Coordinator(onOpenSettings: onOpenSettings)
    }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.allowsInlineMediaPlayback = true
        configuration.defaultWebpagePreferences.allowsContentJavaScript = true

        let weakHandler = WeakScriptMessageHandler(delegate: context.coordinator)
        configuration.userContentController.add(weakHandler, name: Self.messageHandlerName)

        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.isOpaque = false
        webView.backgroundColor = UIColor(red: 9.0 / 255.0, green: 9.0 / 255.0, blue: 11.0 / 255.0, alpha: 1.0)
        webView.scrollView.backgroundColor = webView.backgroundColor
        webView.navigationDelegate = context.coordinator
        webView.uiDelegate = context.coordinator
        webView.allowsBackForwardNavigationGestures = true
        webView.scrollView.contentInsetAdjustmentBehavior = .automatic

        context.coordinator.lastLoadedURLString = urlString
        context.coordinator.lastReloadTrigger = reloadTrigger
        loadURL(urlString, in: webView)

        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {
        context.coordinator.onOpenSettings = onOpenSettings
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

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate, WKScriptMessageHandler {
        var lastLoadedURLString: String?
        var lastReloadTrigger: Int = 0
        var onOpenSettings: (() -> Void)?
        private var downloadDestinations: [ObjectIdentifier: URL] = [:]

        init(onOpenSettings: (() -> Void)? = nil) {
            self.onOpenSettings = onOpenSettings
            super.init()
        }

        func userContentController(
            _ userContentController: WKUserContentController,
            didReceive message: WKScriptMessage
        ) {
            guard message.name == WebViewContainer.messageHandlerName else {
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
                   let url = URL(string: rawURL) {
                    openExternalURL(url)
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

            if scheme.isEmpty || scheme == "about" || scheme == "blob" || scheme == "data" || scheme == "javascript" {
                decisionHandler(.allow)
                return
            }

            // 非 http 与 https 协议转交系统打开，覆盖 apple-magnifier、sidestore、altstore 与 idroid
            if scheme != "http" && scheme != "https" {
                openExternalURL(url)
                decisionHandler(.cancel)
                return
            }

            if navigationAction.shouldPerformDownload || isPackageFile(url: url) {
                decisionHandler(.download)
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
            download.delegate = self
        }

        func webView(
            _ webView: WKWebView,
            navigationResponse: WKNavigationResponse,
            didBecome download: WKDownload
        ) {
            download.delegate = self
        }

        func webView(
            _ webView: WKWebView,
            createWebViewWith configuration: WKWebViewConfiguration,
            for navigationAction: WKNavigationAction,
            windowFeatures: WKWindowFeatures
        ) -> WKWebView? {
            if navigationAction.targetFrame == nil, let url = navigationAction.request.url {
                let scheme = url.scheme?.lowercased() ?? ""
                if !scheme.isEmpty && scheme != "http" && scheme != "https" {
                    openExternalURL(url)
                } else {
                    webView.load(navigationAction.request)
                }
            }
            return nil
        }

        func download(
            _ download: WKDownload,
            decideDestinationUsing response: URLResponse,
            suggestedFilename: String,
            completionHandler: @escaping (URL?) -> Void
        ) {
            let safeName = sanitizeFilename(suggestedFilename)
            let destination = FileManager.default.temporaryDirectory.appendingPathComponent(safeName)

            if FileManager.default.fileExists(atPath: destination.path) {
                try? FileManager.default.removeItem(at: destination)
            }

            downloadDestinations[ObjectIdentifier(download)] = destination
            completionHandler(destination)
        }

        func downloadDidFinish(_ download: WKDownload) {
            guard let destinationURL = downloadDestinations.removeValue(forKey: ObjectIdentifier(download)) else {
                return
            }

            DispatchQueue.main.async { [weak self] in
                self?.presentShareSheet(for: destinationURL)
            }
        }

        func download(
            _ download: WKDownload,
            didFailWithError error: Error,
            resumeData: Data?
        ) {
            if let destinationURL = downloadDestinations.removeValue(forKey: ObjectIdentifier(download)) {
                try? FileManager.default.removeItem(at: destinationURL)
            }

            DispatchQueue.main.async { [weak self] in
                self?.presentErrorAlert(message: error.localizedDescription)
            }
        }

        private func isPackageFile(url: URL) -> Bool {
            let ext = url.pathExtension.lowercased()
            return ext == "ipa" || ext == "tipa"
        }

        private func sanitizeFilename(_ rawName: String) -> String {
            let component = (rawName as NSString).lastPathComponent
                .trimmingCharacters(in: .whitespacesAndNewlines)
            if component.isEmpty || component == "." || component == ".." {
                return "app.ipa"
            }
            return component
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
