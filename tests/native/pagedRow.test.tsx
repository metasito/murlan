// tests/native/pagedRow.test.tsx — the order a screen reader and Tab meet the figures in is the order
// they are drawn in: a page's first row to its end, then its second, then the next page.
import { expect, it } from '@jest/globals';
import React from 'react';
import { Text } from 'react-native';
import { screen } from '@testing-library/react-native';
import { PagedRow } from '@/components/PagedRow';
import { renderApp } from './harness/renderApp';

it.each([1, 2] as const)('figures on %s row(s) a page are met in the order they were given', async (rows) => {
  const names = Array.from({ length: 11 }, (_, i) => `figure ${i}`);
  const view = await renderApp(
    <PagedRow w={80} h={160} abreast={4} between={14} rows={rows} apart={20} middle={60}>
      <>{names.map((name) => <Text key={name}>{name}</Text>)}</>
    </PagedRow>
  );
  const met = screen.getAllByText(/^figure /).map((node) => String(node.props.children));
  expect(met.length).toBeGreaterThanOrEqual(8);
  expect(met).toEqual(names.slice(0, met.length));
  await view.unmount();
});
