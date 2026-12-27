Pod::Spec.new do |s|
  s.name           = 'CardOcr'
  s.version        = '0.1.0'
  s.summary        = 'Reads the text on a photo of a card with Apple Vision, on the device'
  s.license        = 'MIT'
  s.author         = 'YeCatherine'
  s.homepage       = 'https://github.com/YeCatherine/pokedex'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks     = 'Vision'

  # Package.swift and Tests/ are for `swift test` only.
  s.source_files = 'CardOcrModule.swift', 'CardText/*.swift'
end
