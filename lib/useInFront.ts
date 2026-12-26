import { useContext, useEffect, useState } from "react";
import { NavigationContext } from "expo-router/react-navigation";

/** Whether this screen is the one on top, and true outside any navigator: expo-router's own `useIsFocused` throws there. */
export function useInFront(): boolean {
  const navigation = useContext(NavigationContext);
  const [inFront, setInFront] = useState(() => navigation?.isFocused() ?? true);
  useEffect(() => {
    const gone = navigation?.addListener("blur", () => setInFront(false));
    const back = navigation?.addListener("focus", () => setInFront(true));
    return () => {
      gone?.();
      back?.();
    };
  }, [navigation]);
  return inFront;
}
