import { poissonDisk } from "../lib/poisson";
import { mulberry32 } from "../model/stats";

type Props = {
  variant?: "navy" | "black";
  crowd?: number; // How many people share the answers given so far
  className?: string;
};

const palette = {
  navy: { dot: "#15205c", you: "#d83a86" },
  black: { dot: "#000000", you: "#d83a86" },
};

const W = 1000;
const H = 500;
const CX = W / 2;
const CY = H / 2;
const HOLE_RADIUS = 14;
const MIN_RADIUS = HOLE_RADIUS + 40;
const MAX_DOTS = 700;
const EXACT_DOTS = 100;
const DOTS_PER_DECADE = 80;
const EDGE_OPACITY = 0.2;
const DOT_RADIUS = 3;

// Keep positions fixed so that the smaller the crowd, the fewer dots from the outside first
const field = poissonDisk({
  bounds: { xMin: DOT_RADIUS, xMax: W - DOT_RADIUS, yMin: DOT_RADIUS, yMax: H - DOT_RADIUS },
  minDistance: 21,
  random: mulberry32(7),
  accepts: ({ x, y }) => Math.hypot(x - CX, y - CY) >= HOLE_RADIUS,
})
  .map(({ x, y }) => ({ x, y, distance: Math.hypot(x - CX, y - CY) }))
  .sort((a, b) => a.distance - b.distance);

export const crowdDots = (crowd: number) => {
  const others = Math.max(0, Math.round(crowd) - 1); // The centre marker is one person.
  const count = others <= EXACT_DOTS ? others : EXACT_DOTS + DOTS_PER_DECADE * Math.log10(others / EXACT_DOTS);
  return field.slice(0, Math.min(MAX_DOTS, Math.ceil(count)));
};

// Dots fade towards the edge so the ring has no hard edge
const opacityAt = (distance: number, radius: number) => {
  const fromHole = (distance - HOLE_RADIUS) / (radius - HOLE_RADIUS);
  return 1 - (1 - EDGE_OPACITY) * fromHole;
};

/** A ring of dots for the crowd, with a marker in the middle for the person. */
export default function DotField({ variant = "navy", crowd = 1, className = "" }: Props) {
  const colors = palette[variant];
  const points = crowdDots(crowd);
  const radius = Math.max(MIN_RADIUS, points.at(-1)?.distance ?? 0);
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="xMidYMid slice"
      className={`block h-full w-full ${className}`}
      aria-hidden="true"
      focusable="false"
    >
      {points.map((point) => (
        <circle
          key={`${point.x},${point.y}`}
          cx={point.x}
          cy={point.y}
          r={DOT_RADIUS}
          fill={colors.dot}
          opacity={opacityAt(point.distance, radius)}
        />
      ))}
      <circle cx={CX} cy={CY} r={8} fill="none" stroke={colors.dot} stroke-width={2} />
      <circle cx={CX} cy={CY} r={4} fill={colors.you} />
    </svg>
  );
}
