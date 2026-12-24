import { router } from "expo-router";

let outOfGroup: (() => void) | null = null;

/** The online group's own way out: a href of "/" names the group's lobby from inside it, never the menu. */
export function leavesGroupWith(leave: () => void): () => void {
  outOfGroup = leave;
  return () => {
    if (outOfGroup === leave) outOfGroup = null;
  };
}

/** To the menu, whatever lies between. */
export function goHome(): void {
  if (outOfGroup) outOfGroup();
  else router.dismissTo("/");
}

/** One screen back; a typed URL or an opened link can start the stack here, with nothing under it. */
export function leaveScreen(): void {
  if (router.canGoBack()) router.back();
  else if (outOfGroup) outOfGroup();
  else router.replace("/");
}
