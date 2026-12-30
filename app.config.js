// app.json is the app's config; this adds only what depends on a file being there.
const { existsSync } = require("node:fs");
const path = require("node:path");

/**
 * Android's pushes need Firebase's google-services.json. Without it the app builds and runs, and
 * gets no push. The fingerprint hashes it, so builds and updates must see the same file: commit it.
 */
module.exports = ({ config }) =>
  existsSync(path.join(__dirname, "google-services.json"))
    ? { ...config, android: { ...config.android, googleServicesFile: "./google-services.json" } }
    : config;
