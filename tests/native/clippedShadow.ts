// tests/native/clippedShadow.ts — on iOS a view that clips and has a shadow or an outline keeps its children in a box of
// its own, and React Native recycles it with that box: the next view made of it, anywhere in the app, mounts its children
// in the wrong place and the app stops with "Attempt to unmount a view which is mounted inside a different view"
// (react-native#60140, #60304). One such view is enough, and no renderer here or in a browser shows it, so every host
// element made while a test runs is checked, by the condition of `styleWouldClipOverflowInk` in RCTViewComponentView.mm.
import { expect } from '@jest/globals';

type Style = Record<string, unknown>;
interface Fiber { type?: unknown; return: Fiber | null }
interface Seen { style: Style; animated: { value?: Style } | undefined; scrolls: boolean; where: string }

const offences = new Set<string>();
/** What an animated style may still complete: it is filled after its element is made. */
let half: Seen[] = [];

function flat(style: unknown, into: Style = {}): Style {
  if (Array.isArray(style)) for (const layer of style) flat(layer, into);
  else if (style && typeof style === 'object') Object.assign(into, style);
  return into;
}

const clips = ({ overflow }: Style, scrolls: boolean) => scrolls || (overflow !== undefined && overflow !== 'visible');
const inks = ({ boxShadow, outlineWidth }: Style) => (!!boxShadow && boxShadow !== 'none' && (boxShadow as string | unknown[]).length > 0) || !!outlineWidth;

function named(type: unknown): string | undefined {
  const of = type as { displayName?: string; name?: string; type?: unknown; render?: unknown } | null | undefined;
  if (!of || typeof of === 'string') return undefined;
  return of.displayName || of.name || named(of.type) || named(of.render);
}

function madeIn(react: object): string {
  const internals = (react as Record<string, { A?: { getOwner?: () => Fiber | null } | null }>).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  const names: string[] = [];
  for (let at = internals?.A?.getOwner?.() ?? null; at && names.length < 6; at = at.return) {
    const name = named(at.type);
    if (name && name !== names[names.length - 1]) names.push(name);
  }
  return names.join(' in ') || 'no component';
}

/** Watches every element these two make: `react` and its jsx runtimes, whose functions each caller reads anew. */
export function watchHostViews(react: object, runtimes: object[]): void {
  const check = (type: unknown, props: { style?: unknown; testID?: string; jestAnimatedStyle?: { value?: Style } } | null | undefined) => {
    if (typeof type !== 'string' || type === 'Image' || !props) return;
    const [style, animated, scrolls] = [flat(props.style), props.jestAnimatedStyle, /ScrollView/.test(type)];
    const [clip, ink] = [clips(style, scrolls), inks(style)];
    if (!animated && !(clip && ink)) return;
    const seen = { style, animated, scrolls, where: `<${type}${props.testID ? ` testID="${props.testID}"` : ''}> of ${clip && ink ? madeIn(react) : ''}` };
    if (clip && ink) offences.add(seen.where);
    else half.push({ ...seen, where: seen.where + madeIn(react) });
  };
  for (const [module, names] of [[react, ['createElement']], ...runtimes.map((runtime) => [runtime, ['jsx', 'jsxs', 'jsxDEV']])] as [Record<string, unknown>, string[]][]) {
    for (const name of names) {
      const make = module[name] as ((...args: unknown[]) => unknown) | undefined;
      if (!make) continue;
      module[name] = (...args: unknown[]) => {
        check(args[0], args[1] as never);
        return make(...args);
      };
    }
  }
}

export function assertNoClippedShadow(): void {
  for (const { style, animated, scrolls, where } of half) {
    const whole = { ...style, ...animated?.value };
    if (clips(whole, scrolls) && inks(whole)) offences.add(where);
  }
  half = [];
  if (offences.size === 0) return;
  const found = [...offences];
  offences.clear();
  throw new Error(
    [
      'A view with both overflow hidden and a boxShadow or an outline crashes the iPhone app (react-native#60140).',
      'Put the shadow or the outline on an outer view and the clip on one inside it.',
      `Rendered by: ${expect.getState().currentTestName ?? 'this test'}`,
      ...found.map((where) => `  ${where}`),
    ].join('\n')
  );
}
