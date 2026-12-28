const Head = () => {
  throw new Error("expo-router/head is left out of the web bundle: see metro.config.js");
};
Head.Provider = ({ children }) => children;

/** Stands in on web for the router's head, whose provider wraps every app and whose one use is a tag this app never draws. */
module.exports = { Head, default: Head, __esModule: true };
