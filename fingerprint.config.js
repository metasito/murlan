// The fingerprint is EAS Update's runtime version, and by default it hashes package.json's scripts:
// editing a dev command would cut installed builds off from updates.
const { DEFAULT_SOURCE_SKIPS, SourceSkips } = require("@expo/fingerprint");

/** @type {import("@expo/fingerprint").Config} */
module.exports = { sourceSkips: DEFAULT_SOURCE_SKIPS | SourceSkips.PackageJsonScriptsAll };
