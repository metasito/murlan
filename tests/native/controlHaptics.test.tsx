import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import React from 'react';
import { StyleSheet, Text } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { IconButton } from '@/components/IconButton';
import { MenuButton } from '@/components/MenuButton';
import { GoldButton } from '@/components/parts/GoldButton';
import { PictureChoice } from '@/components/parts/PictureChoice';
import { SlabKey } from '@/components/parts/Slab';
import { Track } from '@/components/parts/Track';
import { Toggle } from '@/components/Toggle';
import { RailKnob } from '@/components/table/chrome';
import { SheetSwitch } from '@/components/table/settingsSheet';
import { SettingsProvider, useSettings } from '@/context/SettingsContext';
import { setMotionPreference } from '@/lib/accessibility';
import { hapticsEnabled } from '@/lib/device/feedback';
import { getAnimatedStyle } from './harness/animatedStyle';
import { bootFeedback, haptics } from './helpers/feedback';

const noop = () => {};
const press = async (name: string) => act(async () => { fireEvent.press(screen.getByLabelText(name)); });

function HapticsSwitch() {
  const { hapticsEnabled: on, setHapticsEnabled } = useSettings();
  return <Toggle value={on} onValueChange={setHapticsEnabled} a11yLabel="x" />;
}

function HapticsRow() {
  const { hapticsEnabled: on, setHapticsEnabled } = useSettings();
  return <SheetSwitch scale={1} icon="eye-outline" label="x" a11yHint="y" onChange={setHapticsEnabled} on={on} />;
}

describe('a control answers its own press', () => {
  beforeEach(bootFeedback);

  it.each([
    ['MenuButton', <MenuButton key="k" label="x" onPress={noop} />, ['impactLight']],
    ['a MenuButton that commits', <MenuButton key="k" label="x" onPress={noop} haptic="medium" />, ['impactMedium']],
    ['a MenuButton whose outcome answers', <MenuButton key="k" label="x" onPress={noop} haptic={null} />, []],
    ['a disabled MenuButton', <MenuButton key="k" label="x" onPress={noop} disabled />, []],
    ['IconButton', <IconButton key="k" name="close-outline" label="x" onPress={noop} />, ['impactLight']],
    ['RailKnob', <RailKnob key="k" a11yLabel="x" size={44} scale={1} onPress={noop}><Text>k</Text></RailKnob>, ['impactLight']],
    ['Toggle', <Toggle key="k" value={false} onValueChange={noop} a11yLabel="x" />, ['selection']],
    ['SheetSwitch', <SheetSwitch key="k" scale={1} icon="eye-outline" label="x" a11yHint="y" onChange={noop} on />, ['selection']],
    ['Track', <Track key="k" options={[{ value: 'a', label: 'x' }]} value="a" onChange={noop} />, ['selection']],
  ] as const)('%s', async (_, control, felt) => {
    const r = await render(control as React.ReactElement);
    await press('x');
    expect(haptics()).toEqual(felt);
    await r.unmount();
  });

  it.each([['the menu', HapticsSwitch], ['the table', HapticsRow]] as const)('the haptics switch in %s is felt both going off and coming on', async (_, Switch) => {
    const r = await render(<SettingsProvider><Switch /></SettingsProvider>);
    await act(async () => {});
    await press('x');
    expect([haptics(), hapticsEnabled()]).toEqual([['selection'], false]);
    await press('x');
    expect([haptics(), hapticsEnabled()]).toEqual([['selection', 'selection'], true]);
    await r.unmount();
  });
});

it.each([[true, 'checkmark-outline'], [false, 'close-outline']] as const)('a switch that reads %s shows the %s on its key, and says neither', async (on, shown) => {
  const r = await render(<Toggle value={on} onValueChange={noop} a11yLabel="x" />);
  const glyph = (name: 'checkmark-outline' | 'close-outline') => screen.getByText(String.fromCodePoint(Number(Ionicons.glyphMap[name])), { includeHiddenElements: true });
  for (const name of ['checkmark-outline', 'close-outline'] as const) {
    expect(getAnimatedStyle(glyph(name).parent as never)).toMatchObject({ opacity: name === shown ? 1 : 0 });
  }
  expect(screen.queryAllByText(/[\ue000-\uf8ff]/)).toEqual([]);
  await r.unmount();
});

const TWO = [{ value: 'a', label: 'a' }, { value: 'x', label: 'x' }];
type Host = ReturnType<typeof screen.getByLabelText>;
/** How the control and all it holds is drawn. */
const drawn = (host: Host): unknown[] => [
  StyleSheet.flatten(host.props.style),
  host.props.jestAnimatedStyle && getAnimatedStyle(host as never),
  ...host.children.flatMap((child) => (typeof child === 'string' ? [] : drawn(child as Host))),
];

describe.each(['on', 'off'] as const)('a held control looks held, with reduced motion %s', (motion) => {
  beforeEach(() => {
    jest.useFakeTimers();
    setMotionPreference(motion);
  });
  afterEach(() => {
    setMotionPreference('on');
    jest.useRealTimers();
  });

  it.each([
    ['MenuButton', <MenuButton key="k" label="x" onPress={noop} />],
    ['GoldButton', <GoldButton key="k" text="x" size={16} label="x" onPress={noop} />],
    ['SlabKey', <SlabKey key="k" label="x" onPress={noop}><Text>x</Text></SlabKey>],
    ['IconButton', <IconButton key="k" name="close-outline" label="x" onPress={noop} />],
    ['PictureChoice', <PictureChoice key="k" label="x" selected={false} onPress={noop} style={null}><Text>x</Text></PictureChoice>],
    ['Toggle', <Toggle key="k" value={false} onValueChange={noop} a11yLabel="x" />],
    ['the chosen option of a Track', <Track key="k" options={TWO} value="x" onChange={noop} />],
    ['another option of a Track', <Track key="k" options={TWO} value="a" onChange={noop} />],
  ] as const)('%s', async (_, control) => {
    const r = await render(control as React.ReactElement);
    const all = () => JSON.stringify(drawn(r.root as Host));
    const before = all();
    await act(async () => {
      fireEvent(screen.getByLabelText('x'), 'responderGrant', { persist: noop, nativeEvent: {} });
      jest.advanceTimersByTime(200);
    });
    expect(all()).not.toBe(before);
    await r.unmount();
  });
});
