import { describe, expect, it } from '@jest/globals';
import React from 'react';
import { act, render, screen } from '@testing-library/react-native';
import { makeMutable } from 'react-native-reanimated';
import { getAnimatedStyle } from './harness/animatedStyle';
import { TableRelief } from '@/components/table/tableRelief';

const opacity = () => (getAnimatedStyle(screen.getByTestId('table-relief', { includeHiddenElements: true })) as { opacity?: number }).opacity;

describe('the suit carved into the table', () => {
  it('goes dark with the lamp, so its lines never shine on a darkened table', async () => {
    const level = makeMutable(1);
    await render(<TableRelief level={level} />);
    expect(opacity()).toBe(1);
    await act(() => void (level.value = 0.25));
    await screen.rerender(<TableRelief level={level} />);
    expect(opacity()).toBe(0.25);
  });
});
