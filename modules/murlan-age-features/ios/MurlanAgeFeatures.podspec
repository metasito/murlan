Pod::Spec.new do |s|
  s.name = 'MurlanAgeFeatures'
  s.version = '1.0.0'
  s.summary = 'Whether this iPhone app runs on Vision Pro, where Apple has no age API to ask'
  s.homepage = 'https://github.com/metasito/murlan'
  s.license = 'UNLICENSED'
  s.author = 'Murlan'
  s.platforms = { :ios => '16.4' }
  s.swift_version = '5.9'
  s.source = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '*.swift'
end
