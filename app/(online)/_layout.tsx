import { useEffect } from "react";
import { Stack, Redirect, useGlobalSearchParams, useNavigation, useSegments } from "expo-router";
import { StackActions } from "expo-router/react-navigation";
import { useAuth } from "@/context/AuthContext";
import { returnPathFor } from "@/lib/authRedirect";
import { OnlineGameProvider } from "@/context/OnlineGameContext";
import { useResumeOnline, useSessionReplaced } from "@/context/SocketContext";
import { useOnlineRouting } from "@/context/useOnlineRouting";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { leavesGroupWith } from "@/lib/goHome";
import { SCREENS, STILL_SCREENS, zoomedScreen } from "@/lib/device/orientation";
import { routeErrorBoundary } from "@/components/RouteErrorBoundary";
import { RoomWait } from "@/components/RoomWait";
import { comesFromRoom } from "@/components/rooms/flightPlan";
import { SeatElsewhereDialog } from "@/components/SeatElsewhereDialog";

export const ErrorBoundary = routeErrorBoundary("online");

/** The menu is the stack above's `index`; from a replaced session `useResumeOnline` reopens the socket only as the group mounts again. */
function useWayHome() {
  const navigation = useNavigation();
  const { leaveWith } = useSessionReplaced();
  useEffect(() => {
    const home = () => navigation.dispatch(StackActions.popTo("index"));
    leaveWith(home);
    const forget = leavesGroupWith(home);
    return () => {
      leaveWith(null);
      forget();
    };
  }, [navigation, leaveWith]);
}

function FollowTable() {
  useOnlineRouting();
  useResumeOnline();
  useWayHome();
  return null;
}

export default function OnlineLayout() {
  const { user, loading } = useAuth();
  const reduceMotion = usePrefersReducedMotion();
  const here = returnPathFor(useSegments(), useGlobalSearchParams());

  if (loading) return <RoomWait />;

  if (!user) return <Redirect href={{ pathname: "/auth", params: { next: here } }} />;

  return (
    <OnlineGameProvider userId={user.id}>
      <FollowTable />
      <Stack screenOptions={reduceMotion ? STILL_SCREENS : SCREENS} screenLayout={zoomedScreen}>
        {/* An invite opened from any screen brings the one lobby forward, never a second. */}
        <Stack.Screen name="index" dangerouslySingular />
        <Stack.Screen name="room" />
        <Stack.Screen name="game" options={() => (comesFromRoom() ? { animation: "none" } : {})} />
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
