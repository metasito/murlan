// A test that stands on the web has a browser's pictures (lib/sharp.ts), and here none of them ever comes.
export function browserPictures(): void {
  Object.assign(window, { Image: class { src = ''; decode = () => new Promise<void>(() => {}); } });
}
