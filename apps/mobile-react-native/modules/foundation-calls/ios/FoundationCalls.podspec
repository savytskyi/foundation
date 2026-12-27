Pod::Spec.new do |s|
  s.name           = 'FoundationCalls'
  s.version        = '0.1.0'
  s.summary        = 'PushKit and CallKit for Foundation'
  s.description    = 'Receives VoIP pushes and presents incoming calls before React Native starts.'
  s.license        = { :type => 'MIT' }
  s.author         = 'Foundation contributors'
  s.homepage       = 'https://github.com'
  s.platform       = :ios, '15.1'
  s.source         = { :path => '.' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.dependency 'LiveKitWebRTC'
  s.source_files = '**/*.swift'
end
