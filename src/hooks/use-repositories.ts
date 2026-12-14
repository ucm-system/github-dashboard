"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import type { Repository } from "@/types/dashboard";

export function useRepositories() {
  const [repositories, setRepositories] = useState<Repository[]>([]);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/repositories");
      const json = await res.json();
      if (!json.success) throw new Error(json.error || "加载仓库失败");
      setRepositories(json.data);
      return json.data as Repository[];
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "加载仓库失败");
      return [];
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const add = useCallback(
    async (input: { url: string; githubToken: string }) => {
      const trimmed = input.url.replace(/\/$/, "");
      const parts = trimmed.split("/");
      const res = await fetch("/api/repositories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: trimmed,
          githubToken: input.githubToken,
          owner: parts[parts.length - 2],
          name: parts[parts.length - 1],
        }),
      });
      const json = await res.json();
      if (!json.success) {
        toast.error(json.error || "添加仓库失败");
        return false;
      }
      toast.success("仓库已添加");
      await reload();
      return true;
    },
    [reload]
  );

  const update = useCallback(
    async (id: string, input: { githubToken?: string; isActive?: boolean }) => {
      const res = await fetch(`/api/repositories/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const json = await res.json();
      if (!json.success) {
        toast.error(json.error || "更新仓库失败");
        return false;
      }
      toast.success("仓库已更新");
      await reload();
      return true;
    },
    [reload]
  );

  const remove = useCallback(
    async (id: string) => {
      const res = await fetch(`/api/repositories/${id}`, { method: "DELETE" });
      const json = await res.json();
      if (!json.success) {
        toast.error(json.error || "删除仓库失败");
        return false;
      }
      toast.success("仓库已删除");
      await reload();
      return true;
    },
    [reload]
  );

  return { repositories, loading, reload, add, update, remove };
}
