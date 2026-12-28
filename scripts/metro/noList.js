/** Stands in on web for react-native-web's three lists, which this app draws none of (metro.config.js). */
module.exports = function NoList() {
  throw new Error("FlatList, SectionList and VirtualizedList are left out of the web bundle: see metro.config.js");
};
