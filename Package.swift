// swift-tools-version:5.9
import PackageDescription

var products: [Product] = [
    .library(name: "ProtectCore", targets: ["ProtectCore"]),
]
var targets: [Target] = [
    .target(name: "ProtectCore"),
    .testTarget(name: "ProtectCoreTests", dependencies: ["ProtectCore"]),
]

// The app needs SwiftUI and the Keychain, so it only builds on macOS.
// The core builds and tests on Linux too, which is what the unit stage runs.
#if os(macOS)
products.append(.executable(name: "ProtectSettings", targets: ["ProtectSettings"]))
targets.append(.executableTarget(name: "ProtectSettings", dependencies: ["ProtectCore"]))
#endif

let package = Package(
    name: "ProtectSettings",
    platforms: [.macOS(.v14)],
    products: products,
    targets: targets
)
