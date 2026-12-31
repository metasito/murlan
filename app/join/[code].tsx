import { useEffect, useState } from "react";
import { Redirect, useLocalSearchParams } from "expo-router";
import { useNavigationState } from "expo-router/react-navigation";
import { useAuth } from "@/context/AuthContext";
import { useNotification } from "@/context/NotificationContext";
import { useInvites } from "@/context/SocketContext";
import { joinCode, joinRouteFor } from "@/lib/deepLink";
import { leaveScreen } from "@/lib/goHome";
import { MenuLayout } from "@/components/MenuLayout";
import { LoadingBlock } from "@/components/PageState";
import { useTranslation } from "@/lib/i18n";

/** The group's own routing takes the player to the room; a second group would hold a second table. */
function BackToOnline() {
  useEffect(leaveScreen, []);
  return null;
}

function NoRoom() {
  const { t } = useTranslation();
  const { notifyError } = useNotification();
  useEffect(() => notifyError(t("server.ROOM_NOT_FOUND")), [notifyError, t]);
  return <Redirect href="/" />;
}

export default function JoinScreen() {
  const { t } = useTranslation();
  const { code } = useLocalSearchParams<{ code: string }>();
  const { user, loading } = useAuth();
  const { accept: acceptInvite } = useInvites();
  const roomCode = joinCode(code);
  const below = useNavigationState((stack) => stack.routes[stack.index - 1]?.name);
  // The first answer only: the stack is already without this screen while it renders on its way out.
  const [openedOver] = useState(below);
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
  if (!roomCode) return <NoRoom />;
  if (!signedIn) return <Redirect href={{ pathname: "/auth", params: { next: joinRouteFor(roomCode) } }} />;
  return openedOver === "(online)" ? <BackToOnline /> : <Redirect href="/(online)" />;
}
