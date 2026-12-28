const { AndroidConfig, withAndroidManifest } = require("expo/config-plugins");

/** From Android 16 on, a screen of 600 dp or more turns every app that is no game whichever way it is held, whatever it has locked. */
function declareGame(manifest) {
  AndroidConfig.Manifest.getMainApplicationOrThrow(manifest).$["android:appCategory"] = "game";
  return manifest;
}

module.exports = (config) =>
  withAndroidManifest(config, (mod) => {
    mod.modResults = declareGame(mod.modResults);
    return mod;
  });
module.exports.declareGame = declareGame;
