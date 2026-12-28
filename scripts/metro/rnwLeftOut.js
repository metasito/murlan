/** What a web bundle gets for each react-native-web component metro.config.js leaves out: a use of one fails where it is drawn. */
export default function LeftOutOfTheWebBundle() {
  throw new Error("metro.config.js leaves this react-native component out of the web bundle: take it off RNW_UNUSED there to use it.");
}
