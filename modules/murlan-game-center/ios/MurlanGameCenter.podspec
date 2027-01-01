Pod::Spec.new do |s|
  s.name = 'MurlanGameCenter'
  s.version = '1.0.0'
  s.summary = 'Game Center: sign-in, one leaderboard, achievements and the dashboard'
  s.homepage = 'https://github.com/metasito/murlan'
  s.license = 'UNLICENSED'
  s.author = 'Murlan'
  s.platforms = { :ios => '16.4' }
  s.swift_version = '5.9'
  s.source = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '*.swift'
  s.frameworks = 'GameKit', 'UIKit'
end
