const { withAndroidManifest, withInfoPlist, withPodfileProperties } = require("expo/config-plugins");

module.exports = (config) => {
  if (process.env.EXPO_PUBLIC_DIAGNOSTICS !== "1") return config;
  const cleartext = withAndroidManifest(config, (mod) => {
    mod.modResults.manifest.application[0].$["android:usesCleartextTraffic"] = "true";
    return mod;
  });
  const microphone = withInfoPlist(cleartext, (mod) => {
    mod.modResults.NSMicrophoneUsageDescription = "The bench records the speaker to time sound onsets.";
    return mod;
  });
  // MurlanDiagnostics.podspec reads it: what the store build may not hold is compiled only with it.
  return withPodfileProperties(microphone, (mod) => {
    mod.modResults["murlan.diagnostics"] = "true";
    return mod;
  });
};
