// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "IPAFetchInspector",
    platforms: [
        .macOS(.v13),
        .iOS(.v15),
    ],
    products: [
        .library(
            name: "IpaPackageInspectorCore",
            targets: ["IpaPackageInspectorCore"]
        ),
    ],
    targets: [
        .target(
            name: "IpaPackageInspectorCore",
            path: "Sources",
            exclude: [
                "Assets.xcassets",
                "Info.plist",
                "DownloadCacheManager.swift",
                "IPAFetchApp.swift",
                "WebViewContainer.swift",
            ],
            sources: ["IpaPackageInspector.swift"],
            linkerSettings: [
                .linkedLibrary("z"),
            ]
        ),
        .testTarget(
            name: "IpaPackageInspectorTests",
            dependencies: ["IpaPackageInspectorCore"],
            path: "Tests/IpaPackageInspectorTests",
            linkerSettings: [
                .linkedLibrary("z"),
            ]
        ),
    ]
)
