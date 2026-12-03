import { useCallback, useEffect, useState } from "react";

/** Load-once helper with error state and a manual reload. */
export function useLoad<T>(fn: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(() => {
    setError("");
    fn().then(setData).catch((e) => setError((e as Error).message));
  }, [fn]);
  useEffect(() => { reload(); }, [reload]);
  return { data, setData, error, reload };
}
