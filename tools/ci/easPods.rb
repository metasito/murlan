# Asks Expo's own resolver which pods an EAS iPhone build links prebuilt, every artifact taken as published, and
# fails if one of them is a library package.json sets native flags for or patches/ changes the iOS sources of: the
# binary carries neither. Only EAS sets the URL they come from.
#
#   ruby tools/ci/easPods.rb      (after `expo prebuild --platform ios`)
require 'json'

module Pod
  module UI
    def self.puts(*); end
    def self.info(*); end
    def self.warn(message, *)
      Kernel.warn(message)
    end
  end
end

ENV['EXPO_USE_PRECOMPILED_MODULES'] = '1'
ENV['RCT_USE_PREBUILT_RNCORE'] = '1'
root = File.expand_path('../..', __dir__)
autolinking = Dir.chdir(root) { `node --print "require.resolve('expo-modules-autolinking/package.json')"`.strip }
require File.join(File.dirname(autolinking), 'scripts/ios/precompiled_modules')

resolver = Expo::PrecompiledModules
abort '::error::Expo renamed resolve_own_prebuilt_info: this check no longer looks.' unless resolver.respond_to?(:resolve_own_prebuilt_info, true)
resolver.define_singleton_method(:resolve_own_prebuilt_info) do |pod|
  info = pod_lookup_map[pod]
  info ? { available: true, resolved: [info, info[:product_name], nil] } : { available: false, reason: :missing_config }
end

flagged = JSON.parse(File.read(File.join(root, 'package.json')))
  .select { |_, value| value.is_a?(Hash) && value['staticFeatureFlags'] }.keys.map { |key| "react-native-#{key}" }
IOS_SOURCE = /\.(m|mm|h|hpp|c|cc|cpp|swift|metal|podspec)$/
patched = Dir.glob(File.join(root, 'patches', '*.patch')).flat_map do |patch|
  File.read(patch, encoding: 'UTF-8').scan(%r{^diff --git a/node_modules/((?:@[^/]+/)?[^/]+)/(\S+)})
    .reject { |_, file| file.start_with?('android/') }.select { |_, file| file.match?(IOS_SOURCE) }.map(&:first)
end

Dir.chdir(File.join(root, 'ios')) do
  ours = resolver.send(:invoke_autolinking, 'resolve', platform: 'apple').dig('configuration', 'buildFromSource') || []
  pods = resolver.send(:pod_lookup_map).select { |_, info| info[:type] == :external }
  abort '::error::Expo no longer lists what it prebuilds where this check looks.' if pods.empty?
  prebuilt = lambda do |list|
    resolver.configure(target_platform: 'ios', build_from_source: list)
    pods.keys.select { |pod| resolver.send(:resolve_prebuilt_status, pod)[:available] }
  end
  without = prebuilt.call([])
  with = prebuilt.call(ours)
  library = ->(pod) { pods[pod][:npm_package] }
  stray = ours - without.map(&library)
  abort "::error::Expo prebuilds nothing of #{stray.join(', ')}: buildFromSource names it for nothing." if stray.any?
  lost = (flagged + patched).uniq & with.map(&library)
  abort "::error::EAS would link Expo's binary of #{lost.join(', ')}, without this repository's flags or patches: add it to buildFromSource." if lost.any?
  puts "From source on EAS: #{(without - with).join(', ')}. Prebuilt: #{with.join(', ')}."
end
