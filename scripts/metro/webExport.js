const WEB_EXPORT_ENV = { EXPO_UNSTABLE_METRO_OPTIMIZE_GRAPH: "1", EXPO_UNSTABLE_TREE_SHAKING: "1" };

function platformsOf(argv) {
  const found = [];
  argv.forEach((arg, i) => {
    if (arg === "--platform" || arg === "-p") {
      const value = argv[i + 1];
      if (value !== undefined && !value.startsWith("-")) found.push(value);
    }
    else if (arg.startsWith("--platform=")) found.push(arg.slice("--platform=".length));
  });
  return found;
}

/** Whether this is the web export, which it sets the environment for. */
function configureExport(argv, env, warn) {
  if (!argv.includes("export")) return false;
  const platforms = platformsOf(argv);
  const web = platforms.includes("web");
  if (web) Object.assign(env, WEB_EXPORT_ENV);
  else if (platforms.length === 0) {
    warn("metro.config.js: `expo export` with no --platform builds unshaken; pass --platform web for the shaken web bundle.");
  }
  return web;
}

module.exports = { configureExport };
