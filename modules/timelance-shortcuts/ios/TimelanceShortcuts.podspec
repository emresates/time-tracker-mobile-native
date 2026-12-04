Pod::Spec.new do |s|
  s.name           = 'TimelanceShortcuts'
  s.version        = '1.0.0'
  s.summary        = 'Bridge between the app and its Siri / Shortcuts / Control Center intents.'
  s.description    = 'Reads commands queued by App Intents and publishes the state they show (App Group).'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files = '**/*.{h,m,swift}'
end
