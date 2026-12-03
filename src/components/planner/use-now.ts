"use client";

import { useEffect, useState } from "react";

/** minutes since midnight, updated every minute */
export function useNow(): number {
  const read = () => {
    const t = new Date();
    return t.getHours() * 60 + t.getMinutes();
  };
  const [now, setNow] = useState(read);
  useEffect(() => {
    const h = setInterval(() => setNow(read()), 60_000);
    return () => clearInterval(h);
  }, []);
  return now;
}
