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

// Reanimated only asks a worklet's hash whether it is there and whether it is still the one its hook had last: on
// the web four digits answer both, two in one module never alike, and the other nine or ten do not compress.
function shortHashes(code) {
  const short = new Map();
  const taken = new Set();
  return code.replace(/(\.__workletHash\s*=\s*)(\d+)/g, (_, is, hash) => {
    if (!short.has(hash)) {
      let n = 1000 + (Number(hash) % 9000);
      while (taken.has(n)) n += 1;
      taken.add(n);
      short.set(hash, n);
    }
    return is + short.get(hash);
  });
}

// Terser orders its names by the letters of the one module it is given: in one order everywhere, like code reads
// alike from module to module.
module.exports = (options) => minify({ ...options, code: shortHashes(options.code), config: { ...options.config, mangle: { ...options.config.mangle, nth_identifier: { get } } } });
module.exports.nthName = get;
module.exports.shortHashes = shortHashes;
