"use client";

import { useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { GitBranch, Moon, Plus, Sun, Users } from "lucide-react";
import { useTheme } from "next-themes";
import type { Repository } from "@/types/dashboard";

interface AppHeaderProps {
  repositories: Repository[];
  selectedRepoId: string;
  onSelectRepo: (id: string) => void;
  onAddRepository: (input: { url: string; githubToken: string }) => Promise<boolean>;
  onOpenUserManager: () => void;
}

export function AppHeader({
  repositories,
  selectedRepoId,
  onSelectRepo,
  onAddRepository,
  onOpenUserManager,
}: AppHeaderProps) {
  const { resolvedTheme, setTheme } = useTheme();
  // 主题在服务端拿不到（next-themes 依赖 localStorage）。
  // useSyncExternalStore 的服务端快照为 false、客户端为 true，
  // 挂载前固定按浅色渲染，避免 hydration 不匹配。
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [token, setToken] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const isDark = mounted && resolvedTheme === "dark";

  const submit = async () => {
    if (!url.trim()) return;
    setSubmitting(true);
    const ok = await onAddRepository({ url: url.trim(), githubToken: token.trim() });
    setSubmitting(false);
    if (ok) {
      setOpen(false);
      setUrl("");
      setToken("");
    }
  };

  return (
    <header className="border-b bg-card">
      <div className="container mx-auto flex flex-wrap items-center gap-3 px-4 py-4">
        <div className="flex items-center gap-3">
          <GitBranch className="h-7 w-7 shrink-0 text-primary" aria-hidden="true" />
          <div>
            <h1 className="text-lg font-bold sm:text-2xl">GitHub 贡献看板</h1>
            <p className="hidden text-sm text-muted-foreground sm:block">
              仓库活动量与评审流程指标
            </p>
          </div>
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          {repositories.length > 0 && (
            <Select value={selectedRepoId} onValueChange={onSelectRepo}>
              <SelectTrigger className="w-[180px] sm:w-[260px]" aria-label="选择仓库">
                <SelectValue placeholder="选择仓库" />
              </SelectTrigger>
              <SelectContent>
                {repositories.map((repo) => (
                  <SelectItem key={repo.id} value={repo.id}>
                    {repo.owner}/{repo.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          <Button variant="outline" size="icon" onClick={onOpenUserManager} aria-label="管理用户姓名">
            <Users className="h-4 w-4" />
          </Button>

          <Button
            variant="outline"
            size="icon"
            onClick={() => setTheme(isDark ? "light" : "dark")}
            aria-label={isDark ? "切换到浅色主题" : "切换到深色主题"}
          >
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>

          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button>
                <Plus className="mr-2 h-4 w-4" />
                添加仓库
              </Button>
            </DialogTrigger>
            <DialogContent aria-describedby={undefined}>
              <DialogHeader>
                <DialogTitle>添加仓库</DialogTitle>
              </DialogHeader>
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="repo-url">仓库地址</Label>
                  <Input
                    id="repo-url"
                    placeholder="https://github.com/owner/repo"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="repo-token">GitHub Token</Label>
                  <Input
                    id="repo-token"
                    type="password"
                    placeholder="ghp_xxxxxxxxxxxx"
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                  />
                  <p className="text-sm text-muted-foreground">
                    私有仓库必需；公开仓库也建议配置以避免限流。Token 会加密存储。
                  </p>
                </div>
                <Button onClick={submit} className="w-full" disabled={submitting || !url.trim()}>
                  {submitting ? "添加中…" : "添加仓库"}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      </div>
    </header>
  );
}
