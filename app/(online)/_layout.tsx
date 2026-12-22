import { Stack, Redirect, useGlobalSearchParams, useSegments } from "expo-router";
import { useAuth } from "@/context/AuthContext";
import { returnPathFor } from "@/lib/authRedirect";
import { OnlineGameProvider } from "@/context/OnlineGameContext";
import { useResumeOnline } from "@/context/SocketContext";
import { useOnlineRouting } from "@/context/useOnlineRouting";
import { View, ActivityIndicator } from "react-native";
import { Colors } from '@/lib/theme';
import { routeErrorBoundary } from "@/components/RouteErrorBoundary";
import { SeatElsewhereDialog } from "@/components/SeatElsewhereDialog";

export const ErrorBoundary = routeErrorBoundary("online");

function FollowTable() {
  useOnlineRouting();
  useResumeOnline();
  return null;
}

export default function OnlineLayout() {
  const { user, loading } = useAuth();
  const here = returnPathFor(useSegments(), useGlobalSearchParams());

  if (loading) {
    return (
      <View style={{ flex: 1, backgroundColor: Colors.bg, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator color={Colors.gold} />
      </View>
    );
  }

  if (!user) return <Redirect href={{ pathname: "/auth", params: { next: here } }} />;

  return (
    <OnlineGameProvider userId={user.id}>
      <FollowTable />
      <Stack screenOptions={{ headerShown: false, animation: "fade" }}>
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
