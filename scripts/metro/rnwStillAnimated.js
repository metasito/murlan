// react-native's own `Animated` on web: the app moves everything through Reanimated, and what the router and the
// gesture library draw through it stands still, so each piece is the plain one and a value is only held.
import Image from "react-native-web/dist/exports/Image";
import ScrollView from "react-native-web/dist/exports/ScrollView";
import Text from "react-native-web/dist/exports/Text";
import View from "react-native-web/dist/exports/View";

class Value {
  constructor(value) {
    this.value = value;
  }
  setValue(value) {
    this.value = value;
  }
}

const timing = (value, { toValue }) => ({
  start(done) {
    value.setValue(toValue);
    done?.({ finished: true });
  },
  stop() {},
});

export default { Image, ScrollView, Text, View, Value, timing, createAnimatedComponent: (Component) => Component };
