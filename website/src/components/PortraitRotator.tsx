import { useEffect, useState } from "preact/hooks";
import DotField from "./DotField";

type Props = { population: number; portraits: { sentence: string; crowd: number }[] };

// Keep two digits so the count reads as an estimate ("about 57,000").
const roundToTwoDigits = (n: number): number => {
  if (n <= 0) return 0;
  const step = 10 ** (2 - Math.ceil(Math.log10(n + 1)));
  return Math.round(n * step) / step;
};

const fmt = (n: number) => n.toLocaleString("en-GB");
const INTERVAL = 4000;
const FADE = 350;

export default function PortraitRotator({ population, portraits }: Props) {
  const [idx, setIdx] = useState(0);
  const [shown, setShown] = useState(true);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => {
      setReduced(query.matches);
      if (query.matches) setShown(true);
    };
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (reduced) return;
    let fadeTimer: ReturnType<typeof setTimeout>;
    const timer = setInterval(() => {
      setShown(false);
      fadeTimer = setTimeout(() => {
        setIdx((i) => (i + 1) % portraits.length);
        setShown(true);
      }, FADE);
    }, INTERVAL);
    return () => {
      clearInterval(timer);
      clearTimeout(fadeTimer);
    };
  }, [reduced, portraits.length]);

  const portrait = portraits[idx];
  const fadeStyle = { transitionDuration: `${FADE}ms` };
  const fadeClass = `transition-opacity motion-reduce:transition-none ${shown ? "opacity-100" : "opacity-0"}`;

  return (
    <div class="panel relative border-gold-600 p-4 md:p-0">
      <div class="md:absolute md:top-6 md:left-6 md:z-10 md:bg-gold-400/90">
        <p class="text-sm">Population of the United Kingdom</p>
        <p class="font-serif text-2xl font-light md:text-3xl">{fmt(population)}</p>
      </div>
      <div
        class={`h-[clamp(10rem,27svh,16rem)] mask-y-from-80% md:h-[clamp(16rem,44svh,30rem)] ${fadeClass}`}
        style={fadeStyle}
      >
        <DotField crowd={portrait.crowd} />
      </div>
      <div
        class={`ml-auto flex min-h-20 max-w-xs flex-col justify-end text-right md:absolute md:right-6 md:bottom-6 md:bg-gold-400/90 ${fadeClass}`}
        style={fadeStyle}
      >
        <p class="text-sm text-balance">{portrait.sentence}</p>
        <p class="mt-1 font-serif text-2xl font-light">about {fmt(roundToTwoDigits(portrait.crowd))} people</p>
      </div>
    </div>
  );
}
