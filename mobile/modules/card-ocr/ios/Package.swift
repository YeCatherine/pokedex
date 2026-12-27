// swift-tools-version:5.9
// The reader without Expo, so `swift test` checks it on the Mac (Vision is the
// same framework there). The app builds the same files through CardOcr.podspec.
import PackageDescription

let package = Package(
  name: "CardText",
  platforms: [.iOS(.v16), .macOS(.v13)],
  targets: [
    .target(name: "CardText", path: "CardText"),
    .testTarget(name: "CardTextTests", dependencies: ["CardText"], path: "Tests/CardTextTests"),
  ]
)
