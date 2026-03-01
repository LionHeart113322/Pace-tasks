import type { AnchorRect } from './types';

export type SpotlightHole = {
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
};

function sanitizeDimension(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, value);
}

export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  if (max < min) {
    return min;
  }
  return Math.min(Math.max(value, min), max);
}

export function toLocalRect(targetRect: AnchorRect, containerRect: AnchorRect): AnchorRect {
  return {
    x: targetRect.x - containerRect.x,
    y: targetRect.y - containerRect.y,
    width: targetRect.width,
    height: targetRect.height,
  };
}

export function toSpotlightHole(
  targetRect: AnchorRect,
  options: {
    boundsWidth: number;
    boundsHeight: number;
    padding?: number;
    radius?: number;
  }
): SpotlightHole {
  const boundsWidth = sanitizeDimension(options.boundsWidth);
  const boundsHeight = sanitizeDimension(options.boundsHeight);
  const padding = options.padding ?? 0;
  const requestedRadius = options.radius ?? 0;

  const inflatedX = targetRect.x - padding;
  const inflatedY = targetRect.y - padding;
  const inflatedWidth = sanitizeDimension(targetRect.width + padding * 2);
  const inflatedHeight = sanitizeDimension(targetRect.height + padding * 2);

  const clampedWidth = Math.min(inflatedWidth, boundsWidth);
  const clampedHeight = Math.min(inflatedHeight, boundsHeight);
  const maxX = Math.max(0, boundsWidth - clampedWidth);
  const maxY = Math.max(0, boundsHeight - clampedHeight);

  const x = clampNumber(inflatedX, 0, maxX);
  const y = clampNumber(inflatedY, 0, maxY);
  const radius = clampNumber(requestedRadius, 0, Math.min(clampedWidth, clampedHeight) / 2);

  return {
    x,
    y,
    width: clampedWidth,
    height: clampedHeight,
    radius,
  };
}

export function buildMaskPath(width: number, height: number, hole: SpotlightHole): string {
  const safeWidth = sanitizeDimension(width);
  const safeHeight = sanitizeDimension(height);
  const radius = clampNumber(hole.radius, 0, Math.min(hole.width, hole.height) / 2);
  const right = hole.x + hole.width;
  const bottom = hole.y + hole.height;
  const fullRectPath = `M0 0 H${safeWidth} V${safeHeight} H0 Z`;
  const roundedHolePath = [
    `M${hole.x + radius} ${hole.y}`,
    `H${right - radius}`,
    `A${radius} ${radius} 0 0 1 ${right} ${hole.y + radius}`,
    `V${bottom - radius}`,
    `A${radius} ${radius} 0 0 1 ${right - radius} ${bottom}`,
    `H${hole.x + radius}`,
    `A${radius} ${radius} 0 0 1 ${hole.x} ${bottom - radius}`,
    `V${hole.y + radius}`,
    `A${radius} ${radius} 0 0 1 ${hole.x + radius} ${hole.y}`,
    'Z',
  ].join(' ');
  return `${fullRectPath} ${roundedHolePath}`;
}
