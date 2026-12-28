// tests/native/webImage.test.tsx — react-native-web's Image as `patches/` leaves it: a picture is drawn at once and
// not again as it loads, and one asked for ahead of time any number of times is held once.
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import React, { Profiler } from 'react';
import { act, render } from '@testing-library/react-native';

const Image = (require('react-native-web/dist/exports/Image') as { default: React.ComponentType<{ source: object }> & { prefetch: (uri: string) => Promise<void> } }).default;

class Picture {
  onload: ((e: object) => void) | null = null;
  onerror: ((e: object) => void) | null = null;
  src = '';
  decode = () => Promise.resolve();
}
let asked: Picture[] = [];
const host = window as unknown as { Image: unknown };
const was = host.Image;
beforeEach(() => {
  asked = [];
  host.Image = function () {
    const picture = new Picture();
    asked.push(picture);
    return picture;
  };
});
afterEach(() => void (host.Image = was));

it('draws a picture on its first render, and the same picture no second time', async () => {
  const drawn = jest.fn();
  const view = await render(
    <Profiler id="picture" onRender={drawn}>
      <Image source={{ uri: '/card.webp' }} />
    </Profiler>
  );
  await act(async () => asked[0].onload?.({}));
  expect(view.container.queryAll((node) => node.props.src === '/card.webp')).toHaveLength(1);
  expect(drawn).toHaveBeenCalledTimes(1);
});

it('holds one element for a picture, however often it is asked for ahead of time', async () => {
  for (let match = 0; match < 3; match++) {
    const came = Image.prefetch('/run.webp');
    asked[match].onload?.({});
    await came;
  }
  expect(asked.filter((picture) => picture.onload)).toHaveLength(1);

  const missing = Image.prefetch('/missing.webp');
  asked[3].onerror?.({});
  await expect(missing).rejects.toBeDefined();
  expect(asked[3].onload).toBeNull();
});
