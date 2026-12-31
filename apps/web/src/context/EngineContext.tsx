import type { ReactNode } from "react";
import { useEngineStore, type EngineStatus } from "@/store/useAppStore";

export type { EngineStatus };

/** Engine initializes on demand (when entering engine routes or hovering nav links) to keep / fast. */
export function EngineProvider({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

export function useEngine() {
  const engine = useEngineStore((s) => s.engine);
  const cache = useEngineStore((s) => s.cache);
  const status = useEngineStore((s) => s.status);
  const meta = useEngineStore((s) => s.meta);
  const error = useEngineStore((s) => s.error);
  const init = useEngineStore((s) => s.init);
  const retry = useEngineStore((s) => s.retry);
  const getAnalysisPool = useEngineStore((s) => s.getAnalysisPool);
  return { engine, getAnalysisPool, cache, status, meta, error, init, retry };
}
