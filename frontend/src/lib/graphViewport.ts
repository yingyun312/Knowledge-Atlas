import { getViewportForBounds, type Rect } from '@xyflow/react';

export const MIN_GRAPH_ZOOM = 0.15;
const MIN_OVERVIEW_ZOOM = 0.48;
const OVERVIEW_PADDING = { top: '60px', right: '16px', bottom: '26px', left: '16px' } as const;

export function getOpeningViewport(
  bounds: Rect,
  firstLayerBounds: Rect,
  rootBounds: Rect,
  width: number,
  height: number,
) {
  const fit = (area: Rect) =>
    getViewportForBounds(area, width, height, MIN_GRAPH_ZOOM, 1, OVERVIEW_PADDING);

  const overview = fit(bounds);
  if (overview.zoom >= MIN_OVERVIEW_ZOOM) return overview;

  const firstLayer = fit(firstLayerBounds);
  return firstLayer.zoom >= MIN_OVERVIEW_ZOOM ? firstLayer : fit(rootBounds);
}
