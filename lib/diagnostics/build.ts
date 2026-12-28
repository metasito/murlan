import { Platform, TurboModuleRegistry, type TurboModule } from "react-native";

interface SourceCode extends TurboModule { getConstants(): { scriptURL: string } }

export function benchBuild(): { dev: boolean; scriptURL: string | null } {
  return { dev: __DEV__, scriptURL: Platform.OS === "web" ? null : (TurboModuleRegistry.get<SourceCode>("SourceCode")?.getConstants().scriptURL ?? null) };
}
