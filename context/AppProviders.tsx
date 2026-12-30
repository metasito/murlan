import { QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { queryClient } from "@/lib/query-client";
import { GameProvider } from "@/context/GameContext";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import { SocketProvider } from "@/context/SocketContext";
import { SettingsProvider } from "@/context/SettingsContext";
import { NotificationProvider } from "@/context/NotificationContext";
import { useUnder13 } from "@/lib/device/ageSignal";
import { GameCenterSync } from "@/lib/device/gameCenter";
import { OrientationProvider, TurnedInsets } from "@/lib/device/orientation";
import { MusicHost } from "@/lib/device/musicHost";
import gameCenter from "@/modules/murlan-game-center";

function AccountNotifications({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  return <NotificationProvider accountId={user?.id}>{children}</NotificationProvider>;
}

function AccountGameCenter() {
  const { user } = useAuth();
  const under13 = useUnder13();
  return gameCenter && user && !under13 ? <GameCenterSync key={user.id} userId={user.id} /> : null;
}

/**
 * Every provider the app runs under, in the one order it runs them.
 *
 * ErrorBoundary sits inside SafeAreaProvider: its fallback needs insets to
 * lay itself out. Nothing catches a throw in Settings, Query or SafeArea
 * above it. A table screen's crash stops at its route's own ErrorBoundary
 * export, so the providers below this one stay mounted.
 */
export function AppProviders({ children, random }: { children: React.ReactNode; random?: () => number }) {
  return (
    <SettingsProvider>
      <QueryClientProvider client={queryClient}>
        <SafeAreaProvider>
          <TurnedInsets>
          <ErrorBoundary>
            <GestureHandlerRootView style={{ flex: 1 }}>
              <OrientationProvider>
                <AuthProvider>
                  <AccountGameCenter />
                  <AccountNotifications>
                    <SocketProvider random={random}>
                      <GameProvider>{children}</GameProvider>
                    </SocketProvider>
                  </AccountNotifications>
                </AuthProvider>
              </OrientationProvider>
            </GestureHandlerRootView>
          </ErrorBoundary>
          </TurnedInsets>
        </SafeAreaProvider>
        {/* Outside the ErrorBoundary: a crash screen must not unmount the loop that is playing. */}
        <MusicHost />
      </QueryClientProvider>
    </SettingsProvider>
  );
}
