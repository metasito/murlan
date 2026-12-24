import { StyleSheet } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { a11yHidden } from "@/lib/a11y";

const RELIEF = () => require("../../assets/images/table_relief.webp") as number;

/** The suit carved into the table: shade and light alone, in the picture's alpha, so it takes the colour of the felt under it on Skia and on the fallback alike. It dims with the lamp. */
export function TableRelief({ level }: { level: SharedValue<number> }) {
  const lit = useAnimatedStyle(() => ({ opacity: level.value }));
  return <Animated.Image testID="table-relief" source={RELIEF()} resizeMode="cover" style={[StyleSheet.absoluteFill, styles.picture, lit]} {...a11yHidden()} />;
}

const styles = StyleSheet.create({ picture: { width: "100%", height: "100%" } });
