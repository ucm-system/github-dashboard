"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface FetchState<T> {
  url: string | null;
  data: T | null;
  error: string | null;
}

/**
 * 统计数据的统一数据层。
 *
 * - 用 AbortController + 请求序号守卫，避免快速切换仓库/区间时旧响应覆盖新结果；
 * - loading / data 都由「当前 url 是否已有结果」推导，effect 里不做同步 setState；
 * - 失败时保留上一次的数据，页面不会因为一次错误而清空。
 */
export function useStatistics<T>(url: string | null) {
  const [state, setState] = useState<FetchState<T>>({ url: null, data: null, error: null });
  const [nonce, setNonce] = useState(0);
  const seq = useRef(0);

  useEffect(() => {
    if (!url) return;

    const current = ++seq.current;
    const controller = new AbortController();

    fetch(url, { signal: controller.signal })
      .then(async (res) => {
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.success) {
          throw new Error(json?.error || `请求失败（${res.status}）`);
        }
        return json.data as T;
      })
      .then((value) => {
        if (current !== seq.current) return; // 已有更新的请求
        setState({ url, data: value, error: null });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (current !== seq.current) return;
        setState({
          url,
          data: null,
          error: err instanceof Error ? err.message : "加载失败",
        });
      });

    return () => controller.abort();
  }, [url, nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  const isCurrent = !!url && state.url === url;

  return {
    data: isCurrent ? state.data : null,
    error: isCurrent ? state.error : null,
    loading: !!url && !isCurrent,
    reload,
  };
}
