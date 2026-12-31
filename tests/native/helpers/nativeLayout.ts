// Lays out what a test rendered as a phone does: with Yoga, held to the deviations React Native keeps from CSS
// (`YGErrataAll`, YogaLayoutableShadowNode.cpp). The browser specs lay the same tree out by CSS, and never see a place
// where the two differ. Words are priced, not shaped, so it tells a key ten times too tall from one that is right, not a point.
import { StyleSheet, type TextStyle, type ViewStyle } from 'react-native';
import type { screen } from '@testing-library/react-native';
import { loadYoga, Align, Direction, Display, Edge, Errata, FlexDirection, Gutter, Justify, MeasureMode, Overflow, PositionType, Wrap } from 'yoga-layout/load';

export type Host = ReturnType<typeof screen.getByTestId>;
type Yoga = Awaited<ReturnType<typeof loadYoga>>;
type YogaNode = ReturnType<Yoga['Node']['create']>;
type Size = number | 'auto' | `${number}%` | undefined;
export interface Box { x: number; y: number; w: number; h: number }

/** Compiled once: each load compiles its WebAssembly anew. */
let loading: Promise<Yoga> | undefined;

const LETTER = 0.46;
const LEADING = 1.2;
const INPUT_H = 20;
/** What React Native puts under a scroller's own style (ScrollView.js), which jest's stand-in for it leaves out. */
const SCROLLER = { flexGrow: 1, flexShrink: 1 } as const;
const ALIGN: Record<string, Align> = { auto: Align.Auto, 'flex-start': Align.FlexStart, center: Align.Center, 'flex-end': Align.FlexEnd, stretch: Align.Stretch, baseline: Align.Baseline, 'space-between': Align.SpaceBetween, 'space-around': Align.SpaceAround };
const JUSTIFY: Record<string, Justify> = { 'flex-start': Justify.FlexStart, center: Justify.Center, 'flex-end': Justify.FlexEnd, 'space-between': Justify.SpaceBetween, 'space-around': Justify.SpaceAround, 'space-evenly': Justify.SpaceEvenly };
const DIRECTION: Record<string, FlexDirection> = { row: FlexDirection.Row, column: FlexDirection.Column, 'row-reverse': FlexDirection.RowReverse, 'column-reverse': FlexDirection.ColumnReverse };
const EDGES = [['', Edge.All], ['Horizontal', Edge.Horizontal], ['Vertical', Edge.Vertical], ['Left', Edge.Left], ['Right', Edge.Right], ['Top', Edge.Top], ['Bottom', Edge.Bottom], ['Start', Edge.Start], ['End', Edge.End]] as const;

const wordsOf = (node: Host): string => node.children.map((child) => (typeof child === 'string' ? child : wordsOf(child))).join('');
const scrolls = (host: Host | null) => host !== null && /ScrollView$/.test(host.type);

function styleOf(host: Host): ViewStyle & TextStyle {
  const own = StyleSheet.flatten([host.props.style, (host.props.jestAnimatedStyle as { value?: object } | undefined)?.value]) as ViewStyle & TextStyle;
  if (scrolls(host)) return { ...SCROLLER, flexDirection: host.props.horizontal ? 'row' : 'column', ...own, overflow: 'scroll' };
  // The stand-in keeps the content's style on the scroller, and wraps the content in a bare view, its last child.
  if (scrolls(host.parent) && host.parent!.children.at(-1) === host) return { ...(host.parent!.props.horizontal ? { flexDirection: 'row' as const } : null), ...StyleSheet.flatten(host.parent!.props.contentContainerStyle), ...own };
  return own ?? {};
}

function applyStyle(node: YogaNode, style: ViewStyle & TextStyle): void {
  const of = style as Record<string, never>;
  const given = <T,>(name: string, set: (value: T) => void) => {
    if (of[name] !== undefined && of[name] !== null) set(of[name] as T);
  };
  given<number>('flex', (v) => node.setFlex(v));
  given<number>('flexGrow', (v) => node.setFlexGrow(v));
  given<number>('flexShrink', (v) => node.setFlexShrink(v));
  given<Size>('flexBasis', (v) => node.setFlexBasis(v));
  given<string>('flexDirection', (v) => node.setFlexDirection(DIRECTION[v]));
  given<string>('flexWrap', (v) => node.setFlexWrap(v === 'wrap' ? Wrap.Wrap : Wrap.NoWrap));
  given<string>('alignItems', (v) => node.setAlignItems(ALIGN[v]));
  given<string>('alignSelf', (v) => node.setAlignSelf(ALIGN[v]));
  given<string>('alignContent', (v) => node.setAlignContent(ALIGN[v]));
  given<string>('justifyContent', (v) => node.setJustifyContent(JUSTIFY[v]));
  given<string>('position', (v) => node.setPositionType(v === 'absolute' ? PositionType.Absolute : PositionType.Relative));
  given<string>('display', (v) => node.setDisplay(v === 'none' ? Display.None : Display.Flex));
  given<string>('overflow', (v) => node.setOverflow(v === 'scroll' ? Overflow.Scroll : v === 'hidden' ? Overflow.Hidden : Overflow.Visible));
  given<Size>('width', (v) => node.setWidth(v));
  given<Size>('height', (v) => node.setHeight(v));
  given<Exclude<Size, 'auto'>>('minWidth', (v) => node.setMinWidth(v));
  given<Exclude<Size, 'auto'>>('minHeight', (v) => node.setMinHeight(v));
  given<Exclude<Size, 'auto'>>('maxWidth', (v) => node.setMaxWidth(v));
  given<Exclude<Size, 'auto'>>('maxHeight', (v) => node.setMaxHeight(v));
  given<number>('aspectRatio', (v) => node.setAspectRatio(Number(v)));
  given<number>('gap', (v) => node.setGap(Gutter.All, v));
  given<number>('rowGap', (v) => node.setGap(Gutter.Row, v));
  given<number>('columnGap', (v) => node.setGap(Gutter.Column, v));
  for (const [name, edge] of EDGES) {
    given<Exclude<Size, 'auto'>>(`padding${name}`, (v) => node.setPadding(edge, v));
    given<Size>(`margin${name}`, (v) => node.setMargin(edge, v));
    given<number>(`border${name}Width`, (v) => node.setBorder(edge, v));
    given<Exclude<Size, 'auto'>>(name === '' ? 'inset' : name.toLowerCase(), (v) => node.setPosition(edge, v));
  }
}

/** The box of every host view under `root`, in the points of a window `width` by `height`; `by` CSS as Yoga reads it, with none of what React Native keeps from it. */
export async function layNatively(root: Host, { width, height }: { width: number; height: number }, by: 'phone' | 'css' = 'phone'): Promise<(node: Host) => Box> {
  const yoga = await (loading ??= loadYoga());
  const config = yoga.Config.create();
  config.setErrata(by === 'phone' ? Errata.All : Errata.None);
  const nodes = new Map<Host, YogaNode>();
  const build = (host: Host): YogaNode => {
    const node = yoga.Node.create(config);
    nodes.set(host, node);
    const style = styleOf(host);
    applyStyle(node, style);
    if (host.type === 'Modal') {
      node.setPositionType(PositionType.Absolute);
      node.setWidth(width);
      node.setHeight(height);
    }
    if (host.type === 'Text') {
      // A browser's words give way in a row that is too narrow for them, and a phone's only where they are told to.
      if (by === 'css' && style.flexShrink === undefined && style.flex === undefined) node.setFlexShrink(1);
      const size = style.fontSize ?? 14;
      const line = style.lineHeight ?? size * LEADING;
      const wide = wordsOf(host).length * size * LETTER;
      node.setMeasureFunc((room, mode) => {
        const w = mode === MeasureMode.Undefined ? wide : Math.min(wide, room);
        const lines = Math.min(Math.ceil(wide / Math.max(1, w) - 0.01), (host.props.numberOfLines as number) || Infinity);
        return { width: w, height: lines * line };
      });
      return node;
    }
    if (host.type === 'TextInput') {
      node.setMeasureFunc((room, mode) => ({ width: mode === MeasureMode.Undefined ? 0 : room, height: INPUT_H }));
      return node;
    }
    host.children.filter((child): child is Host => typeof child !== 'string').forEach((child, i) => node.insertChild(build(child), i));
    return node;
  };
  const window = yoga.Node.create(config);
  window.setWidth(width);
  window.setHeight(height);
  const surface = build(root);
  surface.setFlex(1);
  window.insertChild(surface, 0);
  window.calculateLayout(undefined, undefined, Direction.LTR);
  const boxes = new Map<Host, Box>();
  const read = (host: Host, x: number, y: number) => {
    const { left, top, width: w, height: h } = nodes.get(host)!.getComputedLayout();
    boxes.set(host, { x: x + left, y: y + top, w, h });
    host.children.forEach((child) => typeof child !== 'string' && nodes.has(child) && read(child, x + left, y + top));
  };
  read(root, 0, 0);
  window.freeRecursive();
  return (node) => {
    const box = boxes.get(node);
    if (!box) throw new Error(`<${node.type}> was not laid out`);
    return box;
  };
}

/** Less than this is a line of words set a little smaller to fit. */
const SEEN = 2;

/** The outermost views under `root` that a phone lays elsewhere, or in another size, than CSS does; not the words of a point across, which only a reader finds. */
export async function unlikeCss(root: Host, window: { width: number; height: number }): Promise<string[]> {
  const [phone, css] = [await layNatively(root, window), await layNatively(root, window, 'css')];
  const look = (node: Host, named: string): string[] => {
    const name = String(node.props.testID ?? node.props.accessibilityLabel ?? named);
    const [a, b] = [phone(node), css(node)];
    if ((['x', 'y', 'w', 'h'] as const).some((side) => Math.abs(a[side] - b[side]) > SEEN) && Math.max(a.w, a.h) > 1) return [`<${node.type}> in "${name}": ${[a, b].map(({ x, y, w, h }) => `${Math.round(w)}x${Math.round(h)} at ${Math.round(x)},${Math.round(y)}`).join(' on a phone, ')} in CSS`];
    return node.type === 'Text' ? [] : node.children.flatMap((child) => (typeof child === 'string' ? [] : look(child, name)));
  };
  return look(root, 'the page');
}
