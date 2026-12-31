import { router, type Href } from "expo-router";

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

let wayOut = (leave: () => void): void => leave();

/** What a screen does before it goes: the camera's way out of a page (components/pageFlight.ts). */
export function leavesScreenWith(way: (leave: () => void) => void): void {
  wayOut = way;
}

/** One screen back; a typed URL or an opened link can start the stack here, with nothing under it. */
export function leaveScreen(): void {
  wayOut(() => {
    if (router.canGoBack()) router.back();
    else if (outOfGroup) outOfGroup();
    else router.replace("/");
  });
}

/** To what asked for an account, and otherwise back to where the player stood as they came to give one. */
export const leaveFor = (to: string): void => (to === "/" ? leaveScreen() : router.replace(to as Href));
