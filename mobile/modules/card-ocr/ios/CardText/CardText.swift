import CoreGraphics
import Foundation
import ImageIO
import Vision

/// One line of text on a photo, in the shape @pokedex/core's matchCardText reads:
/// the box in fractions of the upright image, counted from its top-left corner.
public struct TextLine {
  public let text: String
  public let box: CGRect
  public let confidence: Double
}

public enum CardTextError: LocalizedError {
  case unreadableImage

  public var errorDescription: String? { "The picture could not be read." }
}

/// Vision counts from the bottom-left corner; the card matcher from the top-left.
/// Boxes that reach past the edge of the picture are cut to it.
func topLeftBox(_ box: CGRect) -> CGRect {
  CGRect(x: box.minX, y: 1 - box.maxY, width: box.width, height: box.height)
    .intersection(CGRect(x: 0, y: 0, width: 1, height: 1))
}

/// Vision's codes for the languages card names come in (the app's eight; Spanish
/// and Italian names are the English ones).
private let cardLanguages = ["en-US", "de-DE", "fr-FR", "es-ES", "it-IT", "ja-JP", "ko-KR", "zh-Hans"]

/// The languages to read, the app's own first: Vision prefers earlier ones, which
/// decides between scripts that share characters (Japanese and Chinese).
func recognitionLanguages(first locale: String?, supported: [String]) -> [String] {
  let readable = cardLanguages.filter(supported.contains)
  guard let locale, let own = readable.first(where: { $0 == locale || $0.hasPrefix(locale + "-") }) else {
    return readable
  }
  return [own] + readable.filter { $0 != own }
}

/// Reads the text on a picture with Apple's Vision framework, on the device.
public func readText(at url: URL, locale: String?) throws -> [TextLine] {
  guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
    let image = CGImageSourceCreateImageAtIndex(source, 0, nil)
  else { throw CardTextError.unreadableImage }
  let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
  let turn = (properties?[kCGImagePropertyOrientation] as? UInt32).flatMap(CGImagePropertyOrientation.init)

  let request = VNRecognizeTextRequest()
  request.recognitionLevel = .accurate
  request.recognitionLanguages = recognitionLanguages(
    first: locale, supported: try request.supportedRecognitionLanguages())
  // Creature names are not dictionary words: "correcting" them does harm.
  request.usesLanguageCorrection = false
  try VNImageRequestHandler(cgImage: image, orientation: turn ?? .up).perform([request])

  return (request.results ?? []).compactMap { observation in
    guard let best = observation.topCandidates(1).first else { return nil }
    return TextLine(
      text: best.string, box: topLeftBox(observation.boundingBox), confidence: Double(best.confidence))
  }
}
