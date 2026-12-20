import * as Comlink from "comlink";
import { useEffect, useRef } from "preact/hooks";
import type { Quiz } from "../data/quiz";
import type { UniquenessApi } from "./uniqueness.worker";

export type UniquenessClient = UniquenessApi & {
  dispose(): void; // Stops the worker and rejects anything still waiting for an answer
};

export function useUniquenessClient(quiz: Quiz | null) {
  const ready = useRef<Promise<UniquenessClient> | null>(null);
  useEffect(() => {
    if (!quiz) return;
    let client: UniquenessClient | undefined;
    ready.current = (async () => {
      client = createUniquenessClient();
      await client.init(quiz.model, quiz.population);
      return client;
    })();
    return () => {
      client?.dispose();
      ready.current = null;
    };
  }, [quiz]);
  return ready;
}

export const createUniquenessClient = (): UniquenessClient => {
  const worker = new Worker(new URL("./uniqueness.worker.ts", import.meta.url), { type: "module" });
  const api = Comlink.wrap<UniquenessApi>(worker);

  // A call whose worker goes away never settles on its own, so race each one
  // against a promise that only ever rejects.
  let fail!: (error: Error) => void;
  const failed = new Promise<never>((_, reject) => {
    fail = reject;
  });
  failed.catch(() => {}); // Nothing may be waiting when the worker stops
  worker.onerror = () => fail(new Error("uniqueness worker failed"));
  const orFail = <T>(call: Promise<T>) => Promise.race([call, failed]);

  return {
    init: (model, population) => orFail(api.init(model, population)),
    compute: (record, scales, draws, seed) => orFail(api.compute(record, scales, draws, seed)),
    dispose: () => {
      fail(new Error("uniqueness worker disposed"));
      api[Comlink.releaseProxy](); // Drops Comlink's own hold on the worker before it stops
      worker.terminate();
    },
  };
};
