"use client";

import { useCallback, useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/**
 * 把看板状态放进 URL（repo / range / from / to / tab / sort / dir / q / bots / self），
 * 刷新和分享都能保持视图。
 */
export interface DashboardParams {
  repo: string;
  range: string;
  from: string;
  to: string;
  tab: string;
  sort: string;
  dir: "asc" | "desc";
  q: string;
  bots: boolean;
  self: boolean;
}

const DEFAULTS: DashboardParams = {
  repo: "",
  range: "30",
  from: "",
  to: "",
  tab: "dashboard",
  sort: "commitCount",
  dir: "desc",
  q: "",
  bots: false,
  self: false,
};

export function useDashboardParams() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const params: DashboardParams = useMemo(() => {
    const get = (key: string, fallback: string) => searchParams.get(key) ?? fallback;
    return {
      repo: get("repo", DEFAULTS.repo),
      range: get("range", DEFAULTS.range),
      from: get("from", DEFAULTS.from),
      to: get("to", DEFAULTS.to),
      tab: get("tab", DEFAULTS.tab),
      sort: get("sort", DEFAULTS.sort),
      dir: searchParams.get("dir") === "asc" ? "asc" : "desc",
      q: get("q", DEFAULTS.q),
      bots: searchParams.get("bots") === "1",
      self: searchParams.get("self") === "1",
    };
  }, [searchParams]);

  const update = useCallback(
    (patch: Partial<DashboardParams>) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(patch)) {
        if (value === undefined || value === null || value === "" || value === false) {
          next.delete(key);
        } else if (value === true) {
          next.set(key, "1");
        } else {
          next.set(key, String(value));
        }
      }
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams]
  );

  return { params, update };
}
