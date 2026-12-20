import { useEffect, useState } from "preact/hooks";
import GBR from "../data/country_models/GBR.json";
import { ageShare } from "../data/quiz";
import type { CountryModel } from "../model/country";
import DotField from "./DotField";

const POPULATION = GBR.pop_num ?? 67_330_000;
const CURRENT_YEAR = new Date().getFullYear();
const MODEL: CountryModel = GBR;

const shareOfValue = (attr: keyof typeof GBR.marginals, value?: string): number => {
  if (!value) return 1;
  const marginal = MODEL.marginals[attr];
  const i = marginal ? marginal.uniqVals.indexOf(value) : -1;
  return i >= 0 ? marginal.probs[i] : 0;
};

const PLACE_NAME: Record<string, string> = {
  "North East": "the North East",
  "North West": "the North West",
  "Yorkshire and the Humber": "Yorkshire",
  "East Midlands": "the East Midlands",
  "West Midlands": "the West Midlands",
  "East of England": "the East of England",
  "South East": "the South East",
  "South West": "the South West",
  "Outer London, Inner London": "London",
};

const MARITAL_WORD = {
  "Single/never married": "single",
  "Married/in union": "married",
  "Separated/divorced/spouse absent": "divorced",
  Widowed: "widowed",
};

type Details = {
  marital?: keyof typeof MARITAL_WORD;
  race?: "Indian" | "Pakistani" | "Black African" | "Chinese";
  employment?: "Employed" | "Unemployed";
};

function portrait(
  sex: "Male" | "Female",
  bornYear: number,
  location: string,
  { marital, race, employment }: Details = {},
) {
  const noun = sex === "Male" ? "man" : "woman";
  const head = [marital && MARITAL_WORD[marital], race, noun].filter(Boolean).join(" ");
  const article = /^[aeiou]/i.test(head) ? "An" : "A";
  const work = employment === "Unemployed" ? ", out of work" : employment ? ", in work" : "";
  const place = PLACE_NAME[location] ?? location;
  const share =
    shareOfValue("Sex", sex) *
    shareOfValue("Marital status", marital) *
    shareOfValue("Home location", location) *
    shareOfValue("Race", race) *
    shareOfValue("Employment", employment) *
    ageShare(MODEL, CURRENT_YEAR - bornYear);
  return {
    sentence: `${article} ${head}, born in ${bornYear}, living in ${place}${work},`,
    crowd: Math.max(1, Math.round(POPULATION * share)),
  };
}

const PORTRAITS = [
  portrait("Male", 1974, "South East", { marital: "Married/in union", employment: "Employed" }),
  portrait("Female", 1999, "Outer London, Inner London", { marital: "Single/never married" }),
  portrait("Female", 1990, "Scotland", { marital: "Married/in union" }),
  portrait("Male", 2004, "North West", { employment: "Employed" }),
  portrait("Female", 1955, "Wales", { marital: "Widowed" }),
  portrait("Male", 1989, "West Midlands", { race: "Pakistani", marital: "Married/in union" }),
  portrait("Female", 1995, "Outer London, Inner London", { race: "Black African", employment: "Employed" }),
  portrait("Male", 1999, "Yorkshire and the Humber", { marital: "Single/never married", employment: "Unemployed" }),
  portrait("Female", 1970, "East of England", { marital: "Separated/divorced/spouse absent", employment: "Employed" }),
  portrait("Male", 1960, "South West", { marital: "Married/in union" }),
  portrait("Female", 1985, "East Midlands", { race: "Indian", marital: "Married/in union", employment: "Employed" }),
  portrait("Male", 2008, "Northern Ireland"),
  portrait("Female", 2004, "North East", { marital: "Single/never married", employment: "Employed" }),
  portrait("Male", 1994, "Outer London, Inner London", { race: "Chinese", employment: "Employed" }),
  portrait("Female", 1974, "North West", { marital: "Married/in union", employment: "Employed" }),
  portrait("Male", 1999, "Wales", { marital: "Single/never married" }),
  portrait("Female", 1959, "South East", { marital: "Widowed", employment: "Unemployed" }),
  portrait("Male", 1989, "East of England", { marital: "Married/in union", employment: "Employed" }),
  portrait("Female", 1995, "Scotland", { marital: "Single/never married", employment: "Employed" }),
  portrait("Male", 1970, "Yorkshire and the Humber", { marital: "Separated/divorced/spouse absent" }),
];

// Keep two digits so the count reads as an estimate ("about 57,000").
const roundToTwoDigits = (n: number): number => {
  if (n <= 0) return 0;
  const step = 10 ** (2 - Math.ceil(Math.log10(n + 1)));
  return Math.round(n * step) / step;
};

const fmt = (n: number) => n.toLocaleString("en-GB");
const INTERVAL = 4000;
const FADE = 350;

export default function PortraitRotator() {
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
        setIdx((i) => (i + 1) % PORTRAITS.length);
        setShown(true);
      }, FADE);
    }, INTERVAL);
    return () => {
      clearInterval(timer);
      clearTimeout(fadeTimer);
    };
  }, [reduced]);

  const portrait = PORTRAITS[idx];
  const fadeStyle = { transitionDuration: `${FADE}ms` };
  const fadeClass = `transition-opacity motion-reduce:transition-none ${shown ? "opacity-100" : "opacity-0"}`;

  return (
    <div class="panel relative border-gold-600 p-4 md:p-0">
      <div class="md:absolute md:top-6 md:left-6 md:z-10 md:bg-gold-400/90">
        <p class="text-sm">Population of the United Kingdom</p>
        <p class="font-serif text-2xl font-light md:text-3xl">{fmt(POPULATION)}</p>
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
