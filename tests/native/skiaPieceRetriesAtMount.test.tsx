import { describe, it, expect } from '@jest/globals';
import { readFileSync } from 'fs';
import { join } from 'path';

// A render test cannot reach skiaPiece: jest here runs without --experimental-vm-modules, so its dynamic import() throws.
describe('a table mounting its Skia piece', () => {
  it('asks the loader that retries a failed CanvasKit load', () => {
    const source = readFileSync(join(__dirname, '../../components/table/feltSkia.web.tsx'), 'utf8');
    const piece = source.slice(source.indexOf('export function skiaPiece'), source.indexOf('const SkiaFelt'));
    expect(piece).toContain('canvasKitLoadsAtMount()');
    expect(piece).not.toMatch(/canvasKitLoads\(\)/);
  });
});
