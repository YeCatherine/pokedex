import ExpoModulesCore

public class CardOcrModule: Module {
  public func definition() -> ModuleDefinition {
    Name("CardOcr")

    // Runs on the module's own queue, so the app stays responsive while Vision works.
    AsyncFunction("readText") { (url: URL, locale: String?) -> [[String: Any]] in
      try readText(at: url, locale: locale).map { line in
        [
          "text": line.text,
          "box": ["x": line.box.minX, "y": line.box.minY, "w": line.box.width, "h": line.box.height],
          "confidence": line.confidence,
        ]
      }
    }
  }
}
