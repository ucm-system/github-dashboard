"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { toast } from "sonner";
import { Check, Pencil, X } from "lucide-react";

interface ManagedUser {
  id: string;
  githubLogin: string;
  realName: string | null;
  avatarUrl: string | null;
  isBot: boolean;
}

interface UserManagerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}

export function UserManagerDialog({ open, onOpenChange, onSaved }: UserManagerDialogProps) {
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [realName, setRealName] = useState("");

  const load = async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/users?limit=500");
      const json = await res.json();
      if (json.success) setUsers(json.data);
    } catch {
      toast.error("加载用户失败");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) void load();
  }, [open]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.githubLogin.toLowerCase().includes(q) || (u.realName ?? "").toLowerCase().includes(q)
    );
  }, [users, query]);

  const save = async (id: string) => {
    try {
      const res = await fetch(`/api/users/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ realName }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || "保存失败");
      toast.success("已保存");
      setEditingId(null);
      setRealName("");
      await load();
      onSaved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "保存失败");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        className="flex max-h-[85vh] w-[95vw] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl"
      >
        <DialogHeader className="border-b px-4 py-3">
          <DialogTitle>用户姓名</DialogTitle>
        </DialogHeader>

        <div className="border-b px-4 py-2">
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索账号或姓名"
            aria-label="搜索用户"
            className="h-8"
          />
        </div>

        {/* 用普通滚动容器：ScrollArea 在 flex 容器里拿不到确定高度，会出现无法滚动的情况 */}
        <div className="min-h-0 flex-1 overflow-y-auto">
          {loading ? (
            <div className="space-y-2 p-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <Skeleton key={i} className="h-8 w-full" />
              ))}
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>用户</TableHead>
                  <TableHead>姓名</TableHead>
                  <TableHead className="w-24 text-right">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={3} className="h-24 text-center text-muted-foreground">
                      没有匹配的用户
                    </TableCell>
                  </TableRow>
                ) : (
                  visible.map((user) => {
                    const editing = editingId === user.id;
                    return (
                      <TableRow key={user.id}>
                        <TableCell className="py-1.5">
                          <div className="flex items-center gap-2">
                            <Avatar className="h-6 w-6">
                              <AvatarImage src={user.avatarUrl ?? undefined} alt="" />
                              <AvatarFallback className="text-xs">
                                {user.githubLogin.charAt(0).toUpperCase()}
                              </AvatarFallback>
                            </Avatar>
                            <span className="truncate font-medium">{user.githubLogin}</span>
                            {user.isBot && (
                              <Badge variant="secondary" className="text-xs">
                                bot
                              </Badge>
                            )}
                          </div>
                        </TableCell>

                        <TableCell className="py-1.5">
                          {editing ? (
                            <Input
                              value={realName}
                              onChange={(e) => setRealName(e.target.value)}
                              placeholder="输入姓名"
                              className="h-8"
                              autoFocus
                              onKeyDown={(e) => {
                                if (e.key === "Enter") void save(user.id);
                                if (e.key === "Escape") setEditingId(null);
                              }}
                            />
                          ) : (
                            <span className="text-sm text-muted-foreground">
                              {user.realName || "—"}
                            </span>
                          )}
                        </TableCell>

                        <TableCell className="py-1.5 text-right">
                          {editing ? (
                            <div className="inline-flex gap-1">
                              <Button
                                size="icon"
                                className="h-7 w-7"
                                onClick={() => save(user.id)}
                                aria-label="保存"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7"
                                onClick={() => setEditingId(null)}
                                aria-label="取消"
                              >
                                <X className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          ) : (
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7"
                              aria-label={`编辑 ${user.githubLogin} 的姓名`}
                              onClick={() => {
                                setEditingId(user.id);
                                setRealName(user.realName ?? "");
                              }}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
