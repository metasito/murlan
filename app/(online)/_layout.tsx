import { useEffect } from "react";
import { Stack, Redirect, useGlobalSearchParams, useNavigation, useSegments } from "expo-router";
import { StackActions } from "expo-router/react-navigation";
import { useAuth } from "@/context/AuthContext";
import { returnPathFor } from "@/lib/authRedirect";
import { OnlineGameProvider } from "@/context/OnlineGameContext";
import { useResumeOnline, useSessionReplaced } from "@/context/SocketContext";
import { useOnlineRouting } from "@/context/useOnlineRouting";
import { View, ActivityIndicator } from "react-native";
import { zoomedScreen } from "@/lib/device/orientation";
import { Colors } from '@/lib/theme';
import { routeErrorBoundary } from "@/components/RouteErrorBoundary";
import { SeatElsewhereDialog } from "@/components/SeatElsewhereDialog";

export const ErrorBoundary = routeErrorBoundary("online");

/**
 * From a replaced session the menu is the stack above's `index`: a href of "/" names this group's own
 * lobby from inside it, and `useResumeOnline` reopens the socket only as the group mounts again.
 */
function useMenuFromReplaced() {
  const navigation = useNavigation();
  const { leaveWith } = useSessionReplaced();
  useEffect(() => {
    leaveWith(() => navigation.dispatch(StackActions.popTo("index")));
    return () => leaveWith(null);
  }, [navigation, leaveWith]);
}

function FollowTable() {
  useOnlineRouting();
  useResumeOnline();
  useMenuFromReplaced();
  return null;
}

export default function OnlineLayout() {
  const { user, loading } = useAuth();
  const here = returnPathFor(useSegments(), useGlobalSearchParams());

  if (loading) {
    return (
      <View style={{ flex: 1, backgroundColor: Colors.bg, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator color={Colors.accentText} />
      </View>
    );
  }

  if (!user) return <Redirect href={{ pathname: "/auth", params: { next: here } }} />;

  return (
    <OnlineGameProvider userId={user.id}>
      <FollowTable />
      <Stack screenOptions={{ headerShown: false, animation: "fade" }} screenLayout={zoomedScreen}>
        {/* An invite opened from any screen brings the one lobby forward, never a second. */}
        <Stack.Screen name="index" dangerouslySingular />
        <Stack.Screen name="room" />
        <Stack.Screen name="game" options={{ animation: "slide_from_bottom" }} />
        <Stack.Screen name="friends" />
        <Stack.Screen name="replay" />
        <Stack.Screen name="leaderboard" />
        <Stack.Screen name="history" />
        <Stack.Screen name="quickmatch" options={{ gestureEnabled: false }} />
      </Stack>
      <SeatElsewhereDialog />
    </OnlineGameProvider>
  );
}
