// Where a phone keeps a view among its native ones, so that a test can say it was left there. React Native moves a view by
// taking it out and putting it back in (Differentiator.cpp), and an input that is taken out loses its keyboard.
import { StyleSheet, type ViewStyle } from 'react-native';
import type { Host } from './nativeLayout';

interface Step { view: Host; stands: string; order: Host[] }

const styleOf = (view: Host) => ({ ...StyleSheet.flatten(view.props.style as ViewStyle), ...(view.props.jestAnimatedStyle as { value?: ViewStyle } | undefined)?.value }) as ViewStyle;

/** Whether a view is one of the phone's own, and whether it holds its children: what `ViewShadowNode::initialize` asks of the props this app changes. */
function standing(view: Host): string {
  if (view.type !== 'View') return 'own';
  const style = styleOf(view);
  const events = style.pointerEvents ?? view.props.pointerEvents;
  const holds =
    view.props.collapsable === false || events === 'none' || events === 'box-only' || !!view.props.nativeID || !!view.props.accessible ||
    (style.opacity ?? 1) !== 1 || !!style.transform || style.zIndex !== undefined || style.display === 'none' || (style.overflow ?? 'visible') !== 'visible' ||
    !!style.filter || !!view.props.accessibilityElementsHidden || !!view.props.accessibilityViewIsModal || (view.props.importantForAccessibility ?? 'auto') !== 'auto';
  const drawn = !!style.backgroundColor || !!view.props.testID || !!style.boxShadow || !!style.outlineWidth || Object.keys(style).some((name) => /^border.*Width$/.test(name));
  return holds ? 'holds' : drawn ? 'own' : 'none';
}

const zOf = (view: Host) => styleOf(view).zIndex ?? 0;

/** Every view from `view` up to the page, each with its siblings in the order a phone draws them. */
export function nativePlace(view: Host): Step[] {
  const steps: Step[] = [];
  for (let at: Host | null = view; at?.parent; at = at.parent) {
    const siblings = at.parent.children.filter((child): child is Host => typeof child !== 'string');
    steps.push({ view: at, stands: standing(at), order: [...siblings].sort((a, b) => zOf(a) - zOf(b)) });
  }
  return steps;
}

/** What moved between the two, in words; nothing where the view stayed in. */
export function movedFrom(before: Step[], after: Step[]): string[] {
  if (before.length !== after.length) return ['it is held by other views'];
  return before.flatMap((was, i) => {
    const now = after[i];
    const name = `<${was.view.type} testID="${was.view.props.testID ?? ''}">, ${i} up`;
    if (was.view !== now.view) return [`${name} was made anew`];
    if (was.stands !== now.stands) return [`${name} went from ${was.stands} to ${now.stands}`];
    const kept = (step: Step, other: Step) => step.order.filter((one) => other.order.includes(one));
    const [a, b] = [kept(was, now), kept(now, was)];
    return a.some((one, at) => one !== b[at]) ? [`${name} is drawn in another order among its siblings`] : [];
  });
}
