import { describe, expect, it } from 'vitest';
import { getOpeningViewport } from './graphViewport';

const root = { x: 40, y: 228, width: 236, height: 76 };
const firstLayer = { x: 40, y: 80, width: 556, height: 372 };

describe('getOpeningViewport', () => {
  it('fits a new graph inside a phone canvas below the tools', () => {
    const { x, y, zoom } = getOpeningViewport(firstLayer, firstLayer, root, 390, 540);

    expect(x + firstLayer.x * zoom).toBeGreaterThanOrEqual(15.9);
    expect(y + firstLayer.y * zoom).toBeGreaterThanOrEqual(59.9);
    expect(x + (firstLayer.x + firstLayer.width) * zoom).toBeLessThanOrEqual(374.1);
    expect(y + (firstLayer.y + firstLayer.height) * zoom).toBeLessThanOrEqual(514.1);
  });

  it('opens on the first layer when far-away branches would shrink the whole graph', () => {
    const expanded = { x: 40, y: -1300, width: 2900, height: 2750 };

    expect(getOpeningViewport(expanded, firstLayer, root, 390, 540)).toEqual(
      getOpeningViewport(firstLayer, firstLayer, root, 390, 540),
    );
  });

  it('keeps the root readable when even the first layer is too wide', () => {
    const spread = { x: -1200, y: -700, width: 2400, height: 1100 };

    expect(getOpeningViewport(spread, spread, root, 320, 360)).toEqual(
      getOpeningViewport(root, root, root, 320, 360),
    );
  });
});
