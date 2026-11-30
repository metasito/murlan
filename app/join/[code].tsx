import { useEffect } from "react";
import { Redirect, useLocalSearchParams } from "expo-router";
import { useAuth } from "@/context/AuthContext";
import { useInvites } from "@/context/SocketContext";
import { joinCode, joinRouteFor } from "@/lib/deepLink";
import { MenuLayout } from "@/components/MenuLayout";
import { LoadingBlock } from "@/components/StateBlock";
import { useTranslation } from "@/lib/i18n";

export default function JoinScreen() {
  const { t } = useTranslation();
  const { code } = useLocalSearchParams<{ code: string }>();
  const { user, loading } = useAuth();
  const { accept: acceptInvite } = useInvites();
  const roomCode = joinCode(code);
  const signedIn = user !== null;

  useEffect(() => {
    if (signedIn && roomCode) acceptInvite(roomCode);
  }, [signedIn, roomCode, acceptInvite]);

  if (loading) {
    return (
      <MenuLayout scrollable={false}>
        <LoadingBlock label={t("common.loading")} />
      </MenuLayout>
    );
  }
  if (!roomCode) return <Redirect href="/" />;
  if (!signedIn) return <Redirect href={{ pathname: "/auth", params: { next: joinRouteFor(roomCode) } }} />;
  return <Redirect href="/(online)" />;
}
