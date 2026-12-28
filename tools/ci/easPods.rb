# Asks Expo's own resolver which pods an EAS iPhone build links prebuilt, every artifact taken as published, and
# fails unless package.json's buildFromSource takes each of its libraries out. Only EAS sets the URL they come from.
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

Dir.chdir(File.join(root, 'ios')) do
  ours = resolver.send(:invoke_autolinking, 'resolve', platform: 'apple').dig('configuration', 'buildFromSource') || []
  abort '::error::Autolinking reads no buildFromSource from package.json.' if ours.empty?
  pods = resolver.send(:pod_lookup_map).select { |_, info| info[:type] == :external }
  prebuilt = lambda do |list|
    resolver.configure(target_platform: 'ios', build_from_source: list)
    pods.keys.select { |pod| resolver.send(:resolve_prebuilt_status, pod)[:available] }
  end
  without = prebuilt.call([])
  with = prebuilt.call(ours)
  ours.each do |library|
    mine = pods.select { |_, info| info[:npm_package] == library }.keys
    abort "::error::Expo prebuilds no pod of #{library}: buildFromSource names it for nothing." if (mine & without).empty?
    abort "::error::EAS would link Expo's binary of #{library}, without this repository's flags and patches." if (mine & with).any?
  end
  puts "From source on EAS: #{(without - with).join(', ')}. Prebuilt: #{with.join(', ')}."
end
