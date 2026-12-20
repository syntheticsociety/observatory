import { poissonDisk } from "../lib/poisson";
import { mulberry32 } from "../model/stats";

const W = 1000;
const H = 500;
const CX = W / 2;
const CY = H / 2;
const HOLE_RADIUS = 32;
const MIN_RADIUS = HOLE_RADIUS + 40;
const MAX_DOTS = 700;
const EXACT_DOTS = 100;
const DOTS_PER_DECADE = 80;
const EDGE_OPACITY = 0.2;
const DOT_RADIUS = 3;

// Keep positions fixed so that the smaller the crowd, the fewer dots from the outside first
const points = poissonDisk({
  bounds: { xMin: DOT_RADIUS, xMax: W - DOT_RADIUS, yMin: DOT_RADIUS, yMax: H - DOT_RADIUS },
  minDistance: 21,
  random: mulberry32(7),
  accepts: ({ x, y }) => Math.hypot(x - CX, y - CY) >= HOLE_RADIUS,
});

// In a fitted frame the two axes scale independently. Remove dots from all edges together.
const byRadius = (scaleY: number) =>
  points
    .map(({ x, y }) => ({ x, y, distance: Math.hypot(x - CX, (y - CY) * scaleY) }))
    .sort((a, b) => a.distance - b.distance);
const field = byRadius(1);
const fittedField = byRadius(W / H);

export const crowdDots = (crowd: number, fit = false) => {
  const others = Math.max(0, Math.round(crowd) - 1); // The centre marker is one person.
  const count = others <= EXACT_DOTS ? others : EXACT_DOTS + DOTS_PER_DECADE * Math.log10(others / EXACT_DOTS);
  return (fit ? fittedField : field).slice(0, Math.min(MAX_DOTS, Math.ceil(count)));
};

// Dots fade towards the edge so the ring has no hard edge
const opacityAt = (distance: number, radius: number) => {
  const fromHole = (distance - HOLE_RADIUS) / (radius - HOLE_RADIUS);
  return 1 - (1 - EDGE_OPACITY) * fromHole;
};

/** A ring of dots for the crowd, with a marker in the middle for the person. */
export default function DotField({ crowd, fit = false }: { crowd: number; fit?: boolean }) {
  const dots = crowdDots(crowd, fit);
  const radius = Math.max(MIN_RADIUS, dots.at(-1)?.distance ?? 0);
  return (
    <svg
      viewBox={fit ? undefined : `0 0 ${W} ${H}`}
      preserveAspectRatio="xMidYMid slice"
      class="block h-full w-full fill-current"
      aria-hidden="true"
      focusable="false"
    >
      {dots.map((point) => (
        <circle
          key={`${point.x},${point.y}`}
          cx={fit ? `${4 + (92 * point.x) / W}%` : point.x}
          cy={fit ? `${6 + (88 * point.y) / H}%` : point.y}
          r={fit ? "0.4%" : DOT_RADIUS}
          opacity={opacityAt(point.distance, radius)}
        />
      ))}
      <circle
        cx="50%"
        cy="50%"
        r={fit ? "1.8%" : 14}
        fill="none"
        stroke="currentColor"
        stroke-width={fit ? 1.25 : 1.75}
      />
      <circle cx="50%" cy="50%" r={fit ? "0.65%" : 5} />
    </svg>
  );
}
