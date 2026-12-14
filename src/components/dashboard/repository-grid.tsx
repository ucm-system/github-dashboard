"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { AlertTriangle, CheckCircle2, RefreshCw, Settings, Trash2 } from "lucide-react";
import { formatDate, formatRelativeTime } from "@/lib/format";
import type { Repository, SyncJob } from "@/types/dashboard";

interface RepositoryGridProps {
  repositories: Repository[];
  onUpdate: (id: string, input: { githubToken?: string; isActive?: boolean }) => Promise<boolean>;
  onRemove: (id: string) => Promise<boolean>;
  onSync: (repositoryId: string, mode: "incremental" | "full") => void;
  syncing: boolean;
  job: SyncJob | null;
}

const STALE_MS = 36 * 3600 * 1000;

function isStale(repo: Repository): boolean {
  if (!repo.lastSyncedAt) return true;
  return Date.now() - new Date(repo.lastSyncedAt).getTime() > STALE_MS;
}

/**
 * 只在异常/过期时给状态文案：健康态不挂"正常"徽标，
 * 从未同步时时间那一行已经写了"从未"，不再重复一遍。
 */
function syncState(repo: Repository): { text: string | null; tone: "ok" | "warn" | "error" } {
  if (repo.lastSyncStatus === "error") return { text: "上次同步失败", tone: "error" };
  if (!repo.lastSyncedAt) return { text: null, tone: "warn" };
  if (isStale(repo)) return { text: "数据可能已过期", tone: "warn" };
  return { text: null, tone: "ok" };
}

/**
 * 仓库页：一个仓库一整行，包含上次同步时间、状态与同步操作。
 * （「上次同步」原先放在看板顶部，现在集中在这里。）
 */
export function RepositoryGrid({
  repositories,
  onUpdate,
  onRemove,
  onSync,
  syncing,
  job,
}: RepositoryGridProps) {
  const [editing, setEditing] = useState<Repository | null>(null);
  const [token, setToken] = useState("");
  const [active, setActive] = useState(true);
  const [deleting, setDeleting] = useState<Repository | null>(null);

  const openEdit = (repo: Repository) => {
    setEditing(repo);
    setToken("");
    setActive(repo.isActive);
  };

  const save = async () => {
    if (!editing) return;
    const ok = await onUpdate(editing.id, {
      ...(token ? { githubToken: token } : {}),
      isActive: active,
    });
    if (ok) setEditing(null);
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    await onRemove(deleting.id);
    setDeleting(null);
  };

  return (
    <>
      {job?.status === "running" && (
        <p className="mb-3 text-sm text-muted-foreground" aria-live="polite">
          同步阶段：{job.phase}
        </p>
      )}

      <div className="space-y-3">
        {repositories.map((repo) => {
          const status = syncState(repo);
          return (
            <Card key={repo.id}>
              <CardContent className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={repo.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="break-all font-medium hover:underline"
                    >
                      {repo.owner}/{repo.name}
                    </a>
                    <Badge variant={repo.hasToken ? "default" : "outline"} className="text-xs">
                      {repo.hasToken ? "已配置 Token" : "无 Token"}
                    </Badge>
                    <Badge variant={repo.isActive ? "secondary" : "outline"} className="text-xs">
                      {repo.isActive ? "参与定时同步" : "不参与定时同步"}
                    </Badge>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                    <span className="flex items-center gap-1.5">
                      {status.tone === "ok" ? (
                        <CheckCircle2 className="h-4 w-4 text-positive" aria-hidden="true" />
                      ) : (
                        <AlertTriangle
                          className={`h-4 w-4 ${
                            status.tone === "error" ? "text-destructive" : "text-amber-500"
                          }`}
                          aria-hidden="true"
                        />
                      )}
                      <span className="font-medium">上次同步：</span>
                      <span>{formatRelativeTime(repo.lastSyncedAt)}</span>
                      {repo.lastSyncedAt && (
                        <span className="text-muted-foreground">
                          （{formatDate(repo.lastSyncedAt)}）
                        </span>
                      )}
                    </span>
                    {status.text && (
                      <span
                        className={
                          status.tone === "error"
                            ? "text-destructive"
                            : "text-amber-600 dark:text-amber-400"
                        }
                      >
                        {status.text}
                      </span>
                    )}
                    {repo.defaultBranch && (
                      <span className="text-muted-foreground">默认分支：{repo.defaultBranch}</span>
                    )}
                  </div>

                  {repo.lastSyncError && (
                    <p className="mt-1 break-all text-xs text-destructive">{repo.lastSyncError}</p>
                  )}
                </div>

                <div className="flex flex-wrap gap-2 lg:shrink-0">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onSync(repo.id, "incremental")}
                    disabled={syncing || !repo.hasToken}
                  >
                    <RefreshCw className={`mr-2 h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
                    增量同步
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onSync(repo.id, "full")}
                    disabled={syncing || !repo.hasToken}
                    title="重新拉取全部历史数据（较慢）"
                  >
                    全量回填
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => openEdit(repo)}
                    aria-label={`编辑 ${repo.name}`}
                  >
                    <Settings className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => setDeleting(repo)}
                    aria-label={`删除 ${repo.name}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>编辑仓库</DialogTitle>
            <DialogDescription>
              {editing?.owner}/{editing?.name}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="edit-token">GitHub Token</Label>
              <Input
                id="edit-token"
                type="password"
                placeholder={editing?.hasToken ? "已配置（留空则保持不变）" : "输入 token 以启用同步"}
                value={token}
                onChange={(e) => setToken(e.target.value)}
              />
              <p className="text-sm text-muted-foreground">Token 会加密存储，不会回显。</p>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox
                id="edit-active"
                checked={active}
                onCheckedChange={(v) => setActive(v === true)}
              />
              <Label htmlFor="edit-active">参与定时同步</Label>
            </div>
            <Button onClick={save} className="w-full">
              保存
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除仓库？</AlertDialogTitle>
            <AlertDialogDescription>
              将删除 {deleting?.owner}/{deleting?.name} 及其所有已同步的原始数据（commits、PR、评审、
              issue、评论），此操作不可撤销。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete}>确认删除</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
