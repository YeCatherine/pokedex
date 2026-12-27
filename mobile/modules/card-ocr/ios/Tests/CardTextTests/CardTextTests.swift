import CoreText
import ImageIO
import UniformTypeIdentifiers
import XCTest

@testable import CardText

final class CardTextTests: XCTestCase {
  // MARK: boxes

  func testVisionsBottomLeftBoxBecomesTopLeft() {
    // A strip across the top of the image: Vision puts its lower edge at 0.9.
    let top = topLeftBox(CGRect(x: 0.1, y: 0.9, width: 0.5, height: 0.08))
    XCTAssertEqual(top.minX, 0.1, accuracy: 1e-9)
    XCTAssertEqual(top.minY, 0.02, accuracy: 1e-9)
    XCTAssertEqual(top.width, 0.5, accuracy: 1e-9)
    XCTAssertEqual(top.height, 0.08, accuracy: 1e-9)
    // The whole image stays the whole image.
    XCTAssertEqual(topLeftBox(CGRect(x: 0, y: 0, width: 1, height: 1)), CGRect(x: 0, y: 0, width: 1, height: 1))
  }

  func testBoxesPastTheEdgeAreCutToTheImage() {
    let box = topLeftBox(CGRect(x: -0.02, y: 0.95, width: 0.5, height: 0.1))
    XCTAssertEqual(box.minX, 0, accuracy: 1e-9)
    XCTAssertEqual(box.minY, 0, accuracy: 1e-9)
    XCTAssertEqual(box.maxX, 0.48, accuracy: 1e-9)
    XCTAssertEqual(box.maxY, 0.05, accuracy: 1e-9)
  }

  // MARK: languages

  func testTheAppsLanguageIsReadFirst() {
    let supported = ["en-US", "fr-FR", "it-IT", "de-DE", "es-ES", "zh-Hans", "ko-KR", "ja-JP"]
    XCTAssertEqual(recognitionLanguages(first: "ja", supported: supported).first, "ja-JP")
    XCTAssertEqual(recognitionLanguages(first: "zh-Hans", supported: supported).first, "zh-Hans")
    XCTAssertEqual(Set(recognitionLanguages(first: "ja", supported: supported)), Set(supported))
    XCTAssertEqual(recognitionLanguages(first: nil, supported: supported).first, "en-US")
  }

  func testLanguagesTheSystemCannotReadAreLeftOut() {
    XCTAssertEqual(recognitionLanguages(first: "ko", supported: ["en-US", "th-TH"]), ["en-US"])
  }

  // MARK: reading a card (a plain template of our own, drawn here)

  func testReadsTheNameNearTheTopOfTheCard() throws {
    let lines = try read(card(name: "Squirtle", hp: "HP 50", number: "No. 007"))
    let name = try XCTUnwrap(lines.first { $0.text.contains("Squirtle") }, "read: \(lines.map(\.text))")
    XCTAssertLessThan(name.box.midY, 0.2)
    XCTAssertLessThan(name.box.minX, 0.2)
    XCTAssertGreaterThan(name.confidence, 0.3)
    XCTAssertLessThanOrEqual(name.confidence, 1)
    let number = try XCTUnwrap(lines.first { $0.text.contains("007") }, "read: \(lines.map(\.text))")
    XCTAssertGreaterThan(number.box.midY, 0.8)
  }

  func testReadsNamesInOtherScripts() throws {
    for (locale, name) in [("ja", "ゼニガメ"), ("ko", "꼬부기"), ("zh-Hans", "杰尼龟"), ("de", "Schiggy")] {
      let lines = try read(card(name: name, hp: "HP 50", number: "No. 007"), locale: locale)
      XCTAssertTrue(lines.contains { $0.text.contains(name) }, "\(locale): read \(lines.map(\.text))")
    }
  }

  func testFollowsThePhotosOrientation() throws {
    // Phones store a portrait photo sideways with a note to turn it.
    let upright = card(name: "Squirtle", hp: "HP 50", number: "No. 007")
    let lines = try read(sideways(upright), orientation: .right)
    let name = try XCTUnwrap(lines.first { $0.text.contains("Squirtle") }, "read: \(lines.map(\.text))")
    XCTAssertLessThan(name.box.midY, 0.2)
  }

  func testAPictureWithoutTextGivesNoLines() throws {
    XCTAssertEqual(try read(card(name: "", hp: "", number: "")).count, 0)
  }

  func testAFileThatIsNotAPictureIsAnError() throws {
    let url = temporaryFile("txt")
    try Data("not a picture".utf8).write(to: url)
    XCTAssertThrowsError(try readText(at: url, locale: nil))
  }

  // MARK: helpers

  private func read(
    _ image: CGImage, orientation: CGImagePropertyOrientation = .up, locale: String? = nil
  ) throws -> [TextLine] {
    let url = temporaryFile("png")
    let out = try XCTUnwrap(CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil))
    CGImageDestinationAddImage(out, image, [kCGImagePropertyOrientation: orientation.rawValue] as CFDictionary)
    XCTAssertTrue(CGImageDestinationFinalize(out))
    return try readText(at: url, locale: locale)
  }

  private func temporaryFile(_ type: String) -> URL {
    let url = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).\(type)")
    addTeardownBlock { try? FileManager.default.removeItem(at: url) }
    return url
  }

  private func card(name: String, hp: String, number: String) -> CGImage {
    let width = 750, height = 1050
    let context = canvas(width, height)
    context.setFillColor(CGColor(red: 0.95, green: 0.9, blue: 0.75, alpha: 1))
    context.fill(CGRect(x: 0, y: 0, width: width, height: height))
    context.setFillColor(CGColor(red: 0.7, green: 0.8, blue: 0.9, alpha: 1))
    context.fill(CGRect(x: 60, y: 480, width: 630, height: 420))
    // CoreGraphics counts up from the bottom: 950 is the top of the card.
    draw(name, size: 58, at: CGPoint(x: 60, y: 950), in: context)
    draw(hp, size: 40, at: CGPoint(x: 560, y: 950), in: context)
    draw(number, size: 30, at: CGPoint(x: 60, y: 60), in: context)
    return context.makeImage()!
  }

  private func canvas(_ width: Int, _ height: Int) -> CGContext {
    CGContext(
      data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
      space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
  }

  private func draw(_ text: String, size: CGFloat, at point: CGPoint, in context: CGContext) {
    let font = CTFontCreateWithName("Helvetica-Bold" as CFString, size, nil)
    let attributed = NSAttributedString(
      string: text,
      attributes: [
        NSAttributedString.Key(kCTFontAttributeName as String): font,
        NSAttributedString.Key(kCTForegroundColorAttributeName as String): CGColor(gray: 0.1, alpha: 1),
      ])
    context.textPosition = point
    CTLineDraw(CTLineCreateWithAttributedString(attributed), context)
  }

  /// The pixels a phone held upright stores: shown right once turned 90° clockwise.
  private func sideways(_ image: CGImage) -> CGImage {
    let context = canvas(image.height, image.width)
    context.translateBy(x: CGFloat(image.height), y: 0)
    context.rotate(by: .pi / 2)
    context.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
    return context.makeImage()!
  }
}
