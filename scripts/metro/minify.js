const minify = require("metro-minify-terser");

const FIRST = "etnaoisrclupdfmhgbvyxwkjqzETNAOISRCLUPDFMHGBVYXWKJQZ$_";
const REST = `${FIRST}0123456789`;

function get(n) {
  let name = FIRST[n % FIRST.length];
  for (let left = Math.floor(n / FIRST.length); left > 0; left = Math.floor(left / REST.length)) {
    left -= 1;
    name += REST[left % REST.length];
  }
  return name;
}

// Terser orders its names by the letters of the one module it is given: in one order everywhere, like code reads
// alike from module to module.
module.exports = (options) => minify({ ...options, config: { ...options.config, mangle: { ...options.config.mangle, nth_identifier: { get } } } });
module.exports.nthName = get;
