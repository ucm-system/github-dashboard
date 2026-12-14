"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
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
      <DialogContent className="flex max-h-[85vh] w-[95vw] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <DialogHeader className="space-y-1 border-b p-5">
          <DialogTitle>用户姓名</DialogTitle>
          <DialogDescription>
            把 GitHub 账号关联到真实姓名，只影响展示；同步不会覆盖这里填写的姓名
          </DialogDescription>
        </DialogHeader>

        <div className="border-b px-5 py-3">
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索账号或姓名"
            aria-label="搜索用户"
          />
        </div>

        <ScrollArea className="min-h-0 flex-1">
          <div className="divide-y px-5 pb-4">
            {loading ? (
              <div className="space-y-3 py-4">
                {Array.from({ length: 6 }).map((_, i) => (
                  <Skeleton key={i} className="h-10 w-full" />
                ))}
              </div>
            ) : visible.length === 0 ? (
              <Empty className="border-0 py-10">
                <EmptyHeader>
                  <EmptyTitle>没有匹配的用户</EmptyTitle>
                  <EmptyDescription>换个关键词试试</EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              visible.map((user) => {
                const editing = editingId === user.id;
                return (
                  <div key={user.id} className="flex items-center gap-3 py-2.5">
                    <Avatar className="h-8 w-8 shrink-0">
                      <AvatarImage src={user.avatarUrl ?? undefined} alt="" />
                      <AvatarFallback>{user.githubLogin.charAt(0).toUpperCase()}</AvatarFallback>
                    </Avatar>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate font-medium">{user.githubLogin}</span>
                        {user.isBot && (
                          <Badge variant="secondary" className="text-xs">
                            bot
                          </Badge>
                        )}
                      </div>
                      {!editing && (
                        <p className="truncate text-sm text-muted-foreground">
                          {user.realName || "未填写姓名"}
                        </p>
                      )}
                    </div>

                    {editing ? (
                      <>
                        <Input
                          value={realName}
                          onChange={(e) => setRealName(e.target.value)}
                          placeholder="输入姓名"
                          className="w-40 sm:w-56"
                          autoFocus
                          onKeyDown={(e) => {
                            if (e.key === "Enter") void save(user.id);
                            if (e.key === "Escape") setEditingId(null);
                          }}
                        />
                        <Button size="icon" variant="default" onClick={() => save(user.id)} aria-label="保存">
                          <Check className="h-4 w-4" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => setEditingId(null)}
                          aria-label="取消"
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`编辑 ${user.githubLogin} 的姓名`}
                        onClick={() => {
                          setEditingId(user.id);
                          setRealName(user.realName ?? "");
                        }}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}
