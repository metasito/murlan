import { describe, it, expect, beforeEach } from '@jest/globals';
import React from 'react';
import { Text } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { IconButton } from '@/components/IconButton';
import { MenuButton } from '@/components/MenuButton';
import { SegmentedControl } from '@/components/SegmentedControl';
import { SettingsRow } from '@/components/SettingsRow';
import { Toggle } from '@/components/Toggle';
import { RailKnob } from '@/components/table/chrome';
import { SettingsProvider, useSettings } from '@/context/SettingsContext';
import { hapticsEnabled } from '@/lib/device/feedback';
import { bootFeedback, haptics } from './helpers/feedback';

const noop = () => {};
const press = async (name: string) => act(async () => { fireEvent.press(screen.getByLabelText(name)); });

function HapticsSwitch() {
  const { hapticsEnabled: on, setHapticsEnabled } = useSettings();
  return <Toggle value={on} onValueChange={setHapticsEnabled} a11yLabel="x" />;
}

function HapticsRow() {
  const { hapticsEnabled: on, setHapticsEnabled } = useSettings();
  return <SettingsRow icon="eye-outline" label="x" onPress={() => setHapticsEnabled(!on)} checked={on} />;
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
    ['SettingsRow', <SettingsRow key="k" icon="eye-outline" label="x" onPress={noop} checked />, ['selection']],
    ['SegmentedControl', <SegmentedControl key="k" segments={[{ key: 'a', label: 'x' }]} selected="a" onSelect={noop} />, ['selection']],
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
