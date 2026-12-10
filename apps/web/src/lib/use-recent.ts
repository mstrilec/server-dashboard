import { useState } from 'react';

/**
 * The last `cap` values of a live reading, one per distinct `at` (snapshot time).
 * Kept in state and adjusted during render, so no effect lags a frame behind.
 */
export function useRecent(at: number | undefined, value: number | undefined, cap = 60): number[] {
  const [buf, setBuf] = useState<{ at: number | undefined; values: number[] }>({
    at: undefined,
    values: [],
  });
  if (at !== undefined && value !== undefined && at !== buf.at) {
    setBuf({ at, values: [...buf.values, value].slice(-cap) });
  }
  return buf.values;
}
