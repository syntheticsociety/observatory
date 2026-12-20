import { useEffect, useId, useLayoutEffect, useRef, useState } from "preact/hooks";

type Props = { bibtex: string; citations: Record<string, string> };

const SwapLabel = ({ idle, flash }: { idle: string; flash: string | null }) => (
  <span class="grid *:col-start-1 *:row-start-1">
    <span class={flash ? "invisible" : ""}>{idle}</span>
    <span key={flash ?? "idle"} class={flash ? "animate-label-swap motion-reduce:animate-none" : "invisible"}>
      Copied
    </span>
  </span>
);

export default function CitationBlock({ bibtex, citations }: Props) {
  const [primary, ...others] = Object.keys(citations);
  // `count` distinguishes consecutive copies, which may otherwise show the very same label.
  const [copied, setCopied] = useState<{ label: string; count: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const picker = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 3000);
    return () => clearTimeout(timer);
  }, [copied]);

  useLayoutEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      const fromKeyboard = event instanceof KeyboardEvent;
      if (fromKeyboard && event.key !== "Escape") return;
      if (!fromKeyboard && picker.current?.contains(event.target as Node)) return;
      setOpen(false);
      if (fromKeyboard) toggle.current?.focus();
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("focusin", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("focusin", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const copy = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied((prev) => ({ label, count: (prev?.count ?? 0) + 1 }));
      setFailed(false);
    } catch {
      setCopied(null);
      setFailed(true);
    }
  };

  const pick = (name: string) => {
    setOpen(false);
    toggle.current?.focus();
    return copy(name, citations[name]);
  };

  const flash = copied && `copy-${copied.count}`;
  const bibtexCopied = copied?.label === "BibTeX";

  return (
    <div>
      <p class="wrap-anywhere">{citations[primary]}</p>
      <div class="mt-4 flex flex-wrap items-start gap-2 text-base">
        <button type="button" class="button" onClick={() => copy("BibTeX", bibtex)}>
          <SwapLabel idle="Copy BibTeX" flash={bibtexCopied ? flash : null} />
        </button>
        <div ref={picker} class="relative inline-flex">
          <button type="button" class="button rounded-r-none" onClick={() => copy(primary, citations[primary])}>
            <SwapLabel idle={`Copy citation as ${primary}`} flash={bibtexCopied ? null : flash} />
          </button>
          <button
            ref={toggle}
            type="button"
            aria-expanded={open}
            aria-controls={open ? menuId : undefined}
            aria-label="Copy in another citation style"
            class="button min-w-11 rounded-l-none border-l-0"
            onClick={() => setOpen((wasOpen) => !wasOpen)}
          >
            <svg
              aria-hidden="true"
              xmlns="http://www.w3.org/2000/svg"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </button>
          {/* The menu opens upwards because the footer ends the page. */}
          {open && (
            <ul id={menuId} class="dropdown-menu panel right-0 bottom-full mb-2 min-w-full">
              {others.map((name) => (
                <li key={name}>
                  <button
                    type="button"
                    class="flex min-h-11 w-full items-center px-4 text-sm whitespace-nowrap hover:bg-lavender-50 focus-visible:-outline-offset-2"
                    onClick={() => pick(name)}
                  >
                    Copy as {name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <p aria-live="polite" class="sr-only">
        {copied ? `${copied.label} citation copied to clipboard` : ""}
      </p>
      {failed && <p class="mt-3 text-sm">Copying failed, please select the citation above and copy it manually.</p>}
    </div>
  );
}
