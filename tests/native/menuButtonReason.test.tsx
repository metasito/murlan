import { describe, it, expect } from '@jest/globals';
import React from 'react';
import { render, screen } from '@testing-library/react-native';

import { MenuButton } from '@/components/MenuButton';

describe('MenuButton reason', () => {
  it('renders under a disabled button and is its hint', async () => {
    await render(<MenuButton label="Inizia" onPress={() => {}} disabled reason="Aspetta altri giocatori" hint="Avvia la partita" />);
    expect(screen.getByText('Aspetta altri giocatori', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Inizia' }).props.accessibilityHint).toBe('Aspetta altri giocatori');
  });

  it('is absent while the button is enabled', async () => {
    await render(<MenuButton label="Inizia" onPress={() => {}} reason="Aspetta altri giocatori" hint="Avvia la partita" />);
    expect(screen.queryByText('Aspetta altri giocatori', { includeHiddenElements: true })).toBeNull();
    expect(screen.getByRole('button', { name: 'Inizia' }).props.accessibilityHint).toBe('Avvia la partita');
  });
});
