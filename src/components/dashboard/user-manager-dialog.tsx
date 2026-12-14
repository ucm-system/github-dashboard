"use client";

import { useEffect, useState } from "react";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { Edit, Save } from "lucide-react";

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
  const [editingId, setEditingId] = useState<string | null>(null);
  const [realName, setRealName] = useState("");

  const load = async () => {
    try {
      const res = await fetch("/api/users?limit=500");
      const json = await res.json();
      if (json.success) setUsers(json.data);
    } catch {
      toast.error("加载用户失败");
    }
  };

  useEffect(() => {
    if (open) void load();
  }, [open]);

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
      <DialogContent className="max-h-[80vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>用户姓名</DialogTitle>
          <DialogDescription>把 GitHub 账号关联到真实姓名，只影响展示</DialogDescription>
        </DialogHeader>

        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>用户</TableHead>
              <TableHead>GitHub 账号</TableHead>
              <TableHead>姓名</TableHead>
              <TableHead className="w-24">操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.map((user) => (
              <TableRow key={user.id}>
                <TableCell>
                  <Avatar className="h-8 w-8">
                    <AvatarImage src={user.avatarUrl ?? undefined} alt="" />
                    <AvatarFallback>{user.githubLogin.charAt(0).toUpperCase()}</AvatarFallback>
                  </Avatar>
                </TableCell>
                <TableCell className="font-medium">
                  {user.githubLogin}
                  {user.isBot && (
                    <Badge variant="secondary" className="ml-2">
                      bot
                    </Badge>
                  )}
                </TableCell>
                <TableCell>
                  {editingId === user.id ? (
                    <Input
                      value={realName}
                      onChange={(e) => setRealName(e.target.value)}
                      placeholder="输入姓名"
                      autoFocus
                    />
                  ) : (
                    user.realName || "-"
                  )}
                </TableCell>
                <TableCell>
                  {editingId === user.id ? (
                    <div className="flex gap-1">
                      <Button size="sm" onClick={() => save(user.id)} aria-label="保存">
                        <Save className="h-4 w-4" />
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setEditingId(null);
                          setRealName("");
                        }}
                      >
                        取消
                      </Button>
                    </div>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      aria-label={`编辑 ${user.githubLogin} 的姓名`}
                      onClick={() => {
                        setEditingId(user.id);
                        setRealName(user.realName ?? "");
                      }}
                    >
                      <Edit className="h-4 w-4" />
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </DialogContent>
    </Dialog>
  );
}
