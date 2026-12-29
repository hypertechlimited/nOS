export type ShapeCategory = 'Geometric' | 'Navigation' | 'Nature' | 'Interface';

export interface VectorShapeDef {
  id: string;
  name: string;
  category: ShapeCategory;
  /** SVG path(s) authored on a canonical 24x24 grid */
  paths: string[];
  fillRule?: 'evenodd' | 'nonzero';
  /** Normalized polygon / parametric canvas drawer centered at (cx, cy) with radius r */
  drawCanvas: (ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, filled?: boolean) => void;
}

function drawPolygon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  sides: number,
  rotationRad = -Math.PI / 2,
  filled = false
) {
  ctx.beginPath();
  for (let i = 0; i < sides; i += 1) {
    const a = rotationRad + (i * Math.PI * 2) / sides;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  if (filled) ctx.fill();
  ctx.stroke();
}

function drawStarPolygon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerRatio: number,
  points: number,
  filled = false
) {
  ctx.beginPath();
  const total = points * 2;
  for (let i = 0; i < total; i += 1) {
    const r = i % 2 === 0 ? outerR : outerR * innerRatio;
    const a = -Math.PI / 2 + (i * Math.PI) / points;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  if (filled) ctx.fill();
  ctx.stroke();
}

export const SHAPE_LIBRARY: VectorShapeDef[] = [
  {
    id: 'squircle',
    name: 'Squircle',
    category: 'Geometric',
    paths: ['M12 3C18.5 3 21 5.5 21 12C21 18.5 18.5 21 12 21C5.5 21 3 18.5 3 12C3 5.5 5.5 3 12 3Z'],
    drawCanvas: (ctx, cx, cy, r, filled) => {
      const k = r * 0.88;
      const rad = r * 0.42;
      ctx.beginPath();
      ctx.roundRect(cx - k, cy - k, k * 2, k * 2, rad);
      if (filled) ctx.fill();
      ctx.stroke();
    },
  },
  {
    id: 'triangle',
    name: 'Prism',
    category: 'Geometric',
    paths: ['M12 3.5L21 19.5H3L12 3.5Z'],
    drawCanvas: (ctx, cx, cy, r, filled) => drawPolygon(ctx, cx, cy, r, 3, -Math.PI / 2, filled),
  },
  {
    id: 'diamond',
    name: 'Diamond',
    category: 'Geometric',
    paths: ['M12 2.5L21.5 12L12 21.5L2.5 12L12 2.5Z'],
    drawCanvas: (ctx, cx, cy, r, filled) => drawPolygon(ctx, cx, cy, r, 4, -Math.PI / 2, filled),
  },
  {
    id: 'pentagon',
    name: 'Pentagon',
    category: 'Geometric',
    paths: ['M12 2.5L21 9L17.5 19.8H6.5L3 9L12 2.5Z'],
    drawCanvas: (ctx, cx, cy, r, filled) => drawPolygon(ctx, cx, cy, r, 5, -Math.PI / 2, filled),
  },
  {
    id: 'hexagon',
    name: 'Hexagon',
    category: 'Geometric',
    paths: ['M12 2.5L20.2 7.25V16.75L12 21.5L3.8 16.75V7.25L12 2.5Z'],
    drawCanvas: (ctx, cx, cy, r, filled) => drawPolygon(ctx, cx, cy, r, 6, -Math.PI / 2, filled),
  },
  {
    id: 'octagon',
    name: 'Octagon',
    category: 'Geometric',
    paths: ['M8.2 3H15.8L21 8.2V15.8L15.8 21H8.2L3 15.8V8.2L8.2 3Z'],
    drawCanvas: (ctx, cx, cy, r, filled) => drawPolygon(ctx, cx, cy, r, 8, Math.PI / 8, filled),
  },
  {
    id: 'star5',
    name: 'Star',
    category: 'Nature',
    paths: ['M12 2.5L14.9 8.6L21.6 9.5L16.7 14.2L17.9 20.9L12 17.7L6.1 20.9L7.3 14.2L2.4 9.5L9.1 8.6L12 2.5Z'],
    drawCanvas: (ctx, cx, cy, r, filled) => drawStarPolygon(ctx, cx, cy, r, 0.44, 5, filled),
  },
  {
    id: 'starburst',
    name: 'Sunburst',
    category: 'Nature',
    paths: ['M12 2L14.2 6.8L19.1 4.9L17.2 9.8L22 12L17.2 14.2L19.1 19.1L14.2 17.2L12 22L9.8 17.2L4.9 19.1L6.8 14.2L2 12L6.8 9.8L4.9 4.9L9.8 6.8L12 2Z'],
    drawCanvas: (ctx, cx, cy, r, filled) => drawStarPolygon(ctx, cx, cy, r, 0.56, 8, filled),
  },
  {
    id: 'heart',
    name: 'Heart',
    category: 'Nature',
    paths: ['M12 20.4C12 20.4 3.5 14.8 3.5 8.8C3.5 6.1 5.6 4 8.2 4C9.9 4 11.3 4.9 12 6.2C12.7 4.9 14.1 4 15.8 4C18.4 4 20.5 6.1 20.5 8.8C20.5 14.8 12 20.4 12 20.4Z'],
    drawCanvas: (ctx, cx, cy, r, filled) => {
      ctx.beginPath();
      const s = r * 0.9;
      ctx.moveTo(cx, cy + s * 0.85);
      ctx.bezierCurveTo(cx - s * 1.25, cy + s * 0.1, cx - s * 1.1, cy - s * 0.95, cx, cy - s * 0.35);
      ctx.bezierCurveTo(cx + s * 1.1, cy - s * 0.95, cx + s * 1.25, cy + s * 0.1, cx, cy + s * 0.85);
      ctx.closePath();
      if (filled) ctx.fill();
      ctx.stroke();
    },
  },
  {
    id: 'cloud',
    name: 'Cloud',
    category: 'Nature',
    paths: ['M7.5 18.5H17.5C19.7 18.5 21.5 16.7 21.5 14.5C21.5 12.5 20 10.8 18 10.6C17.4 7.4 14.6 5 11.2 5C7.4 5 4.4 8 4.4 11.8C4.4 12 4.4 12.2 4.4 12.4C3 13 2.2 14.3 2.2 15.8C2.2 17.3 3.4 18.5 4.9 18.5H7.5Z'],
    drawCanvas: (ctx, cx, cy, r, filled) => {
      ctx.beginPath();
      ctx.arc(cx - r * 0.42, cy + r * 0.18, r * 0.38, Math.PI * 0.5, Math.PI * 1.45);
      ctx.arc(cx - r * 0.05, cy - r * 0.2, r * 0.48, Math.PI * 1.05, Math.PI * 1.92);
      ctx.arc(cx + r * 0.48, cy + r * 0.1, r * 0.38, Math.PI * 1.5, Math.PI * 0.5);
      ctx.closePath();
      if (filled) ctx.fill();
      ctx.stroke();
    },
  },
  {
    id: 'crescent',
    name: 'Crescent',
    category: 'Nature',
    paths: ['M19.5 14.8A7.8 7.8 0 0 1 9.2 4.5A8.2 8.2 0 1 0 19.5 14.8Z'],
    drawCanvas: (ctx, cx, cy, r, filled) => {
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.85, Math.PI * 0.25, Math.PI * 1.75);
      ctx.quadraticCurveTo(cx - r * 0.1, cy, cx + Math.cos(Math.PI * 0.25) * r * 0.85, cy + Math.sin(Math.PI * 0.25) * r * 0.85);
      ctx.closePath();
      if (filled) ctx.fill();
      ctx.stroke();
    },
  },
  {
    id: 'wave',
    name: 'Harmonic Wave',
    category: 'Nature',
    paths: ['M2.5 12C5 7 7.5 7 10 12C12.5 17 15 17 17.5 12C19 9 20.5 9 21.5 11'],
    drawCanvas: (ctx, cx, cy, r) => {
      ctx.beginPath();
      const w = r * 1.8;
      for (let i = 0; i <= 32; i += 1) {
        const t = i / 32;
        const x = cx - w / 2 + t * w;
        const y = cy + Math.sin(t * Math.PI * 2) * (r * 0.45);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    },
  },
  {
    id: 'arrow',
    name: 'Arrow Vector',
    category: 'Navigation',
    paths: ['M3.5 12H19.5M14 6.5L20 12L14 17.5'],
    drawCanvas: (ctx, cx, cy, r) => {
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.85, cy);
      ctx.lineTo(cx + r * 0.85, cy);
      ctx.moveTo(cx + r * 0.3, cy - r * 0.55);
      ctx.lineTo(cx + r * 0.88, cy);
      ctx.lineTo(cx + r * 0.3, cy + r * 0.55);
      ctx.stroke();
    },
  },
  {
    id: 'compass',
    name: 'Compass Rose',
    category: 'Navigation',
    paths: ['M12 2.5L14.5 9.5L21.5 12L14.5 14.5L12 21.5L9.5 14.5L2.5 12L9.5 9.5L12 2.5Z'],
    drawCanvas: (ctx, cx, cy, r, filled) => drawStarPolygon(ctx, cx, cy, r, 0.3, 4, filled),
  },
  {
    id: 'mappin',
    name: 'Waypoint Pin',
    category: 'Navigation',
    paths: ['M12 21.2C12 21.2 18.5 15.1 18.5 10A6.5 6.5 0 1 0 5.5 10C5.5 15.1 12 21.2 12 21.2Z'],
    drawCanvas: (ctx, cx, cy, r, filled) => {
      ctx.beginPath();
      ctx.arc(cx, cy - r * 0.25, r * 0.55, Math.PI, 0, false);
      ctx.quadraticCurveTo(cx + r * 0.55, cy + r * 0.35, cx, cy + r * 0.9);
      ctx.quadraticCurveTo(cx - r * 0.55, cy + r * 0.35, cx - r * 0.55, cy - r * 0.25);
      ctx.closePath();
      if (filled) ctx.fill();
      ctx.stroke();
    },
  },
  {
    id: 'bolt',
    name: 'Lightning',
    category: 'Interface',
    paths: ['M13.2 2.5L5.2 13.4H11.6L10.6 21.5L18.8 10.6H12.4L13.2 2.5Z'],
    drawCanvas: (ctx, cx, cy, r, filled) => {
      ctx.beginPath();
      ctx.moveTo(cx + r * 0.15, cy - r * 0.9);
      ctx.lineTo(cx - r * 0.65, cy + r * 0.12);
      ctx.lineTo(cx - r * 0.02, cy + r * 0.12);
      ctx.lineTo(cx - r * 0.18, cy + r * 0.9);
      ctx.lineTo(cx + r * 0.65, cy - r * 0.12);
      ctx.lineTo(cx + r * 0.02, cy - r * 0.12);
      ctx.closePath();
      if (filled) ctx.fill();
      ctx.stroke();
    },
  },
  {
    id: 'shield',
    name: 'Shield',
    category: 'Interface',
    paths: ['M12 2.8L19.5 5.8V11.6C19.5 16.4 16.3 19.9 12 21.5C7.7 19.9 4.5 16.4 4.5 11.6V5.8L12 2.8Z'],
    drawCanvas: (ctx, cx, cy, r, filled) => {
      ctx.beginPath();
      ctx.moveTo(cx, cy - r * 0.9);
      ctx.lineTo(cx + r * 0.78, cy - r * 0.56);
      ctx.lineTo(cx + r * 0.78, cy + r * 0.05);
      ctx.quadraticCurveTo(cx + r * 0.72, cy + r * 0.65, cx, cy + r * 0.92);
      ctx.quadraticCurveTo(cx - r * 0.72, cy + r * 0.65, cx - r * 0.78, cy + r * 0.05);
      ctx.lineTo(cx - r * 0.78, cy - r * 0.56);
      ctx.closePath();
      if (filled) ctx.fill();
      ctx.stroke();
    },
  },
  {
    id: 'speech',
    name: 'Callout',
    category: 'Interface',
    paths: ['M5 4.5H19A2.5 2.5 0 0 1 21.5 7V15A2.5 2.5 0 0 1 19 17.5H10L5.5 21V17.5H5A2.5 2.5 0 0 1 2.5 15V7A2.5 2.5 0 0 1 5 4.5Z'],
    drawCanvas: (ctx, cx, cy, r, filled) => {
      ctx.beginPath();
      ctx.roundRect(cx - r * 0.85, cy - r * 0.68, r * 1.7, r * 1.15, r * 0.25);
      if (filled) ctx.fill();
      ctx.stroke();
    },
  },
];

export const SHAPE_MAP: Record<string, VectorShapeDef> = Object.fromEntries(
  SHAPE_LIBRARY.map((s) => [s.id, s])
);
