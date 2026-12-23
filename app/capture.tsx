import { Text } from "react-native";
import { CaptureSlot } from "@/components/CaptureSlot";
import { MenuLayout } from "@/components/MenuLayout";
import { captureEnabled } from "@/lib/captureRoute";
import { Colors, Type } from "@/lib/theme";

export default function CaptureScreen() {
  if (!captureEnabled()) {
    return (
      <MenuLayout>
        <Text style={{ ...Type.body, color: Colors.textMuted }}>The capture screen is a development or e2e build only.</Text>
      </MenuLayout>
    );
  }
  return <CaptureSlot />;
}
