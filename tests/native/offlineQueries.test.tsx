// tests/native/offlineQueries.test.tsx — a page opened on a phone with no network says so, and loads by itself once there is one.
import { describe, it, expect, jest } from '@jest/globals';
import { QueryObserver } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react-native';

import { queryClient } from '@/lib/query-client';
import { setConnectivity } from './harness/env';

describe('a page asked for with no network', () => {
  it('fails at once rather than waiting unsaid, and is asked again on reconnecting', async () => {
    // Twice: the first mount finds the listener the module made at import, which setup.ts has cleared since.
    queryClient.mount();
    queryClient.unmount();
    queryClient.mount();
    await setConnectivity(false);
    const ask = jest.fn<() => Promise<string>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue('rows');
    const page = new QueryObserver(queryClient, { queryKey: ['page'], queryFn: ask });
    const stop = page.subscribe(() => {});

    await waitFor(() => expect(page.getCurrentResult().isError).toBe(true));
    expect(ask).toHaveBeenCalledTimes(1);

    await setConnectivity(null);
    await waitFor(() => expect(page.getCurrentResult().data).toBe('rows'));
    stop();
    queryClient.unmount();
    queryClient.clear();
  });
});
