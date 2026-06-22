"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { RefreshCw, Download, Trash2, Plus, GitBranch, MessageSquare, GitPullRequest, GitCommit, Users, Edit, Save, Moon, Sun, Settings, CalendarIcon, ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { useTheme } from "next-themes";
import { format } from "date-fns";
import type { DateRange } from "react-day-picker";

/** Format a Date as YYYY-MM-DD (for the statistics API + CSV filename). */
function toYmd(date: Date): string {
  return format(date, "yyyy-MM-dd");
}

/** Parse YYYY-MM-DD into a Date at local midnight (avoids UTC off-by-one). */
function parseYmd(value: string): Date | undefined {
  if (!value) return undefined;
  const [y, m, d] = value.split("-").map(Number);
  if (!y || !m || !d) return undefined;
  return new Date(y, m - 1, d);
}

/** Start of the current month → today, as YYYY-MM-DD. */
function thisMonthRange(): { start: string; end: string } {
  const now = new Date();
  return {
    start: toYmd(new Date(now.getFullYear(), now.getMonth(), 1)),
    end: toYmd(now),
  };
}

/** Jan 1 of the current year → today, as YYYY-MM-DD. */
function thisYearRange(): { start: string; end: string } {
  const now = new Date();
  return {
    start: toYmd(new Date(now.getFullYear(), 0, 1)),
    end: toYmd(now),
  };
}

/**
 * Resolve a time-range selection into either a {days} preset or a
 * {startDate, endDate} date range, in the form the statistics API expects.
 * "month" / "year" are date-range presets computed from the current date.
 */
function resolveTimeRange(
  timeRange: string,
  customStartDate: string,
  customEndDate: string
): { days: number } | { startDate: string; endDate: string } {
  if (timeRange === "custom" && customStartDate && customEndDate) {
    return { startDate: customStartDate, endDate: customEndDate };
  }
  if (timeRange === "month") {
    const r = thisMonthRange();
    return { startDate: r.start, endDate: r.end };
  }
  if (timeRange === "year") {
    const r = thisYearRange();
    return { startDate: r.start, endDate: r.end };
  }
  return { days: parseInt(timeRange, 10) };
}

/** Convert the start/end strings into a react-day-picker DateRange. */
function toRange(start: string, end: string): DateRange | undefined {
  const from = parseYmd(start);
  const to = parseYmd(end);
  if (!from || !to) return undefined;
  return { from, to };
}

interface Repository {
  id: string;
  name: string;
  owner: string;
  url: string;
  isActive: boolean;
  hasToken?: boolean;
  createdAt: string;
  updatedAt: string | null;
}

interface UserStatistics {
  userId: string;
  userName: string;
  userAvatar: string | null;
  userRealName: string | null;
  commitCount: number;
  prOpenCount: number;
  prMergedCount: number;
  prClosedCount: number;
  reviewCount: number;
  validReviewCount: number;
  approvalCount: number;
  mergeCount: number;
  issueCount: number;
  additions: number;
  deletions: number;
}

export default function GitHubStatsPage() {
  const { theme, setTheme } = useTheme();
  const [repositories, setRepositories] = useState<Repository[]>([]);
  const [selectedRepo, setSelectedRepo] = useState<Repository | null>(null);
  const [statistics, setStatistics] = useState<UserStatistics[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [showAddRepoDialog, setShowAddRepoDialog] = useState(false);
  const [newRepoUrl, setNewRepoUrl] = useState("");
  const [newRepoToken, setNewRepoToken] = useState("");

  // Edit repository
  const [showEditRepoDialog, setShowEditRepoDialog] = useState(false);
  const [editingRepo, setEditingRepo] = useState<Repository | null>(null);
  const [editRepoToken, setEditRepoToken] = useState("");
  const [editRepoActive, setEditRepoActive] = useState(true);

  // Time range: preset ("0" | "7" | "30" | "90") or "custom".
  // customStartDate/customEndDate are kept as YYYY-MM-DD strings for API compatibility.
  const [timeRange, setTimeRange] = useState<string>("30");
  const [customStartDate, setCustomStartDate] = useState("");
  const [customEndDate, setCustomEndDate] = useState("");
  const [rangePickerOpen, setRangePickerOpen] = useState(false);
  // `range` is the calendar selection; it commits to customStartDate/customEndDate
  // as soon as a complete range (from + to) is picked. The popover stays open so the
  // user can keep adjusting (shadcn DatePickerWithRange behaviour — no auto-close).
  const [range, setRange] = useState<DateRange | undefined>(() => toRange(customStartDate, customEndDate));

  // Live update from the calendar: commit a complete range immediately, but don't
  // close the popover (the user closes it by clicking away / pressing Esc).
  const handleRangeSelect = (r: DateRange | undefined) => {
    setRange(r);
    if (r?.from && r?.to) {
      setCustomStartDate(toYmd(r.from));
      setCustomEndDate(toYmd(r.to));
      setTimeRange("custom");
    }
  };

  // A preset shortcut: commit and close.
  const selectPreset = (value: string) => {
    setTimeRange(value);
    setRangePickerOpen(false);
  };

  const onPopoverOpenChange = (open: boolean) => {
    setRangePickerOpen(open);
    // Seed the calendar with the current custom range, or the last 30 days, when opening.
    if (open && (!range?.from || !range?.to)) {
      const to = new Date();
      const from = new Date();
      from.setDate(from.getDate() - 30);
      setRange({ from, to });
    }
  };

  // User management
  const [showUserManager, setShowUserManager] = useState(false);
  const [users, setUsers] = useState<any[]>([]);
  const [editingUser, setEditingUser] = useState<any>(null);
  const [userRealNameInput, setUserRealNameInput] = useState("");

  // Load repositories on mount
  useEffect(() => {
    loadRepositories();
  }, []);

  // Load statistics when repository or date range changes
  useEffect(() => {
    if (!selectedRepo) return;
    const r = resolveTimeRange(timeRange, customStartDate, customEndDate);
    if ("days" in r) {
      loadStatistics(selectedRepo.id, r.days);
    } else if (r.startDate && r.endDate) {
      loadStatisticsByDateRange(selectedRepo.id, r.startDate, r.endDate);
    }
  }, [selectedRepo, timeRange, customStartDate, customEndDate]);

  const loadRepositories = async () => {
    try {
      const response = await fetch("/api/repositories");
      const data = await response.json();
      if (data.success) {
        setRepositories(data.data);
        if (data.data.length > 0 && !selectedRepo) {
          setSelectedRepo(data.data[0]);
        }
      }
    } catch (error) {
      console.error("Failed to load repositories:", error);
      toast.error("Failed to load repositories");
    }
  };

  const loadStatistics = async (repoId: string, days: number) => {
    try {
      setLoading(true);
      const response = await fetch(`/api/statistics?repositoryId=${repoId}&days=${days}`);
      const data = await response.json();
      if (data.success) {
        setStatistics(data.data);
      }
    } catch (error) {
      console.error("Failed to load statistics:", error);
      toast.error("Failed to load statistics");
    } finally {
      setLoading(false);
    }
  };

  const loadStatisticsByDateRange = async (repoId: string, startDate: string, endDate: string) => {
    try {
      setLoading(true);
      const response = await fetch(`/api/statistics?repositoryId=${repoId}&startDate=${startDate}&endDate=${endDate}`);
      const data = await response.json();
      if (data.success) {
        setStatistics(data.data);
      }
    } catch (error) {
      console.error("Failed to load statistics:", error);
      toast.error("Failed to load statistics");
    } finally {
      setLoading(false);
    }
  };

  const refreshStatistics = async () => {
    if (!selectedRepo) return;

    try {
      setRefreshing(true);
      const body: any = { repositoryId: selectedRepo.id };
      const r = resolveTimeRange(timeRange, customStartDate, customEndDate);
      if ("days" in r) {
        body.days = r.days;
      } else {
        body.startDate = r.startDate;
        body.endDate = r.endDate;
      }

      const response = await fetch("/api/statistics/refresh", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        // Add timeout to prevent hanging
        signal: AbortSignal.timeout(300000), // 5 minutes timeout
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error("API error:", response.status, errorText);
        throw new Error(`API error: ${response.status} - ${errorText}`);
      }

      const data = await response.json();
      if (data.success) {
        const { commits, pullRequests, issues } = data.data;
        toast.success(`Statistics refreshed: ${commits} commits, ${pullRequests} PRs, ${issues} issues`);
        reloadCurrentStats();
      } else {
        toast.error(data.error || "Failed to refresh statistics");
      }
    } catch (error) {
      console.error("Failed to refresh statistics:", error);
      toast.error(error instanceof Error ? error.message : "Failed to refresh statistics");
    } finally {
      setRefreshing(false);
    }
  };

  const addRepository = async () => {
    try {
      const response = await fetch("/api/repositories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: newRepoUrl,
          githubToken: newRepoToken,
          name: newRepoUrl.split("/").pop(),
          owner: newRepoUrl.split("/").slice(-2)[0],
        }),
      });
      const data = await response.json();
      if (data.success) {
        toast.success("Repository added successfully");
        setShowAddRepoDialog(false);
        setNewRepoUrl("");
        setNewRepoToken("");
        loadRepositories();
      } else {
        toast.error(data.error || "Failed to add repository");
      }
    } catch (error) {
      console.error("Failed to add repository:", error);
      toast.error("Failed to add repository");
    }
  };

  const deleteRepository = async (id: string) => {
    if (!confirm("Are you sure you want to delete this repository?")) return;

    try {
      const response = await fetch(`/api/repositories/${id}`, {
        method: "DELETE",
      });
      const data = await response.json();
      if (data.success) {
        toast.success("Repository deleted successfully");
        loadRepositories();
        setSelectedRepo(null);
        setStatistics([]);
      } else {
        toast.error(data.error || "Failed to delete repository");
      }
    } catch (error) {
      console.error("Failed to delete repository:", error);
      toast.error("Failed to delete repository");
    }
  };

  const openEditRepoDialog = (repo: Repository) => {
    setEditingRepo(repo);
    setEditRepoToken("");
    setEditRepoActive(repo.isActive);
    setShowEditRepoDialog(true);
  };

  const updateRepository = async () => {
    if (!editingRepo) return;

    try {
      const updateData: any = { isActive: editRepoActive };
      if (editRepoToken) {
        updateData.githubToken = editRepoToken;
      }

      const response = await fetch(`/api/repositories/${editingRepo.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updateData),
      });
      const data = await response.json();
      if (data.success) {
        toast.success("Repository updated successfully");
        setShowEditRepoDialog(false);
        setEditingRepo(null);
        setEditRepoToken("");
        loadRepositories();
      } else {
        toast.error(data.error || "Failed to update repository");
      }
    } catch (error) {
      console.error("Failed to update repository:", error);
      toast.error("Failed to update repository");
    }
  };

  const exportData = async () => {
    if (!selectedRepo) return;

    try {
      // Build URL with time range parameters
      let url = `/api/export?repositoryId=${selectedRepo.id}&format=csv`;
      const r = resolveTimeRange(timeRange, customStartDate, customEndDate);
      if ("days" in r) {
        url += `&days=${r.days}`;
      } else {
        url += `&startDate=${r.startDate}&endDate=${r.endDate}`;
      }

      const response = await fetch(url);
      if (response.ok) {
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `statistics-${selectedRepo.name}-${getRangeSlug()}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
        toast.success("Data exported successfully");
      } else {
        toast.error("Failed to export data");
      }
    } catch (error) {
      console.error("Failed to export data:", error);
      toast.error("Failed to export data");
    }
  };

  const loadUsers = async () => {
    try {
      const response = await fetch("/api/users");
      const data = await response.json();
      if (data.success) {
        setUsers(data.data);
      }
    } catch (error) {
      console.error("Failed to load users:", error);
      toast.error("Failed to load users");
    }
  };

  const openUserManager = () => {
    loadUsers();
    setShowUserManager(true);
  };

  const startEditUser = (user: any) => {
    setEditingUser(user);
    setUserRealNameInput(user.realName || "");
  };

  const saveUserRealName = async () => {
    if (!editingUser) return;

    try {
      const response = await fetch(`/api/users/${editingUser.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ realName: userRealNameInput }),
      });
      const data = await response.json();
      if (data.success) {
        toast.success("User real name updated successfully");
        setEditingUser(null);
        setUserRealNameInput("");
        loadUsers();
        // Reload statistics to reflect changes
        reloadCurrentStats();
      } else {
        toast.error(data.error || "Failed to update user");
      }
    } catch (error) {
      console.error("Failed to update user:", error);
      toast.error("Failed to update user");
    }
  };

  /** Reload statistics for the selected repo using the current time-range selection. */
  const reloadCurrentStats = () => {
    if (!selectedRepo) return;
    const r = resolveTimeRange(timeRange, customStartDate, customEndDate);
    if ("days" in r) {
      loadStatistics(selectedRepo.id, r.days);
    } else if (r.startDate && r.endDate) {
      loadStatisticsByDateRange(selectedRepo.id, r.startDate, r.endDate);
    }
  };

  const getFormattedDateRange = () => {
    if (timeRange === "custom" || timeRange === "month" || timeRange === "year") {
      const r = resolveTimeRange(timeRange, customStartDate, customEndDate);
      if ("startDate" in r) {
        const from = parseYmd(r.startDate);
        const to = parseYmd(r.endDate);
        if (from && to) return `${format(from, "MMM d, yyyy")} – ${format(to, "MMM d, yyyy")}`;
      }
      return timeRange === "month" ? "This Month" : timeRange === "year" ? "This Year" : "Custom range";
    }
    const dayCount = parseInt(timeRange, 10);
    if (isNaN(dayCount) || dayCount === 0) return "All Time";
    const endDate = new Date();
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - dayCount);
    return `${format(startDate, "MMM d, yyyy")} – ${format(endDate, "MMM d, yyyy")}`;
  };

  /** Short label shown on the range-picker trigger button. */
  const getRangeLabel = () => {
    if (timeRange === "month") return "This Month";
    if (timeRange === "year") return "This Year";
    if (timeRange === "custom") {
      const from = parseYmd(customStartDate);
      const to = parseYmd(customEndDate);
      if (from && to) return `${format(from, "MMM d, yyyy")} – ${format(to, "MMM d, yyyy")}`;
      return "Select range";
    }
    const dayCount = parseInt(timeRange, 10);
    if (isNaN(dayCount) || dayCount === 0) return "All Time";
    return `Last ${dayCount} days`;
  };

  /** Filesystem-safe slug for the CSV filename (e.g. "last-30-days", "all-time", "2026-01-05_to_2026-02-03"). */
  const getRangeSlug = () => {
    const r = resolveTimeRange(timeRange, customStartDate, customEndDate);
    if ("startDate" in r) {
      if (timeRange === "month") return "this-month";
      if (timeRange === "year") return "this-year";
      return `${r.startDate}_to_${r.endDate}`;
    }
    if (r.days === 0) return "all-time";
    return `last-${r.days}-days`;
  };

  const calculateTotalStats = () => {
    return statistics.reduce(
      (acc, stat) => ({
        totalCommits: acc.totalCommits + stat.commitCount,
        totalPRs: acc.totalPRs + stat.prOpenCount + stat.prMergedCount + stat.prClosedCount,
        totalReviews: acc.totalReviews + stat.reviewCount,
        totalValidReviews: acc.totalValidReviews + (stat.validReviewCount || 0),
        totalAdditions: acc.totalAdditions + (stat.additions || 0),
        totalDeletions: acc.totalDeletions + (stat.deletions || 0),
        totalUsers: statistics.length,
      }),
      {
        totalCommits: 0,
        totalPRs: 0,
        totalReviews: 0,
        totalValidReviews: 0,
        totalAdditions: 0,
        totalDeletions: 0,
        totalUsers: 0,
      }
    );
  };

  const totalStats = calculateTotalStats();

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="border-b bg-card">
        <div className="container mx-auto px-4 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <GitBranch className="h-8 w-8 text-primary" />
              <div>
                <h1 className="text-2xl font-bold">GitHub Statistics</h1>
                <p className="text-sm text-muted-foreground">Track repository contributions</p>
              </div>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="icon" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
                {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </Button>
              <Button variant="outline" onClick={openUserManager}>
                <Users className="mr-2 h-4 w-4" />
                Manage Users
              </Button>
              <Dialog open={showAddRepoDialog} onOpenChange={setShowAddRepoDialog}>
                <DialogTrigger asChild>
                  <Button>
                    <Plus className="mr-2 h-4 w-4" />
                    Add Repository
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Add Repository</DialogTitle>
                    <DialogDescription>
                      Add a GitHub repository to track its statistics
                    </DialogDescription>
                  </DialogHeader>
                  <div className="space-y-4">
                    <div>
                      <Label htmlFor="repo-url">Repository URL</Label>
                      <Input
                        id="repo-url"
                        placeholder="https://github.com/owner/repo"
                        value={newRepoUrl}
                        onChange={(e) => setNewRepoUrl(e.target.value)}
                      />
                    </div>
                    <div>
                      <Label htmlFor="repo-token">GitHub Token</Label>
                      <Input
                        id="repo-token"
                        type="password"
                        placeholder="ghp_xxxxxxxxxxxx"
                        value={newRepoToken}
                        onChange={(e) => setNewRepoToken(e.target.value)}
                      />
                      <p className="text-sm text-muted-foreground mt-1">Required for private repos or to avoid rate limits</p>
                    </div>
                    <Button onClick={addRepository} className="w-full">
                      Add Repository
                    </Button>
                  </div>
                </DialogContent>
              </Dialog>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="container mx-auto px-4 py-6">
        {repositories.length === 0 ? (
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-16">
              <GitBranch className="mb-4 h-16 w-16 text-muted-foreground" />
              <h3 className="mb-2 text-lg font-semibold">No repositories yet</h3>
              <p className="mb-4 text-center text-muted-foreground">
                Add your first GitHub repository to start tracking statistics
              </p>
              <Button onClick={() => setShowAddRepoDialog(true)}>
                <Plus className="mr-2 h-4 w-4" />
                Add Repository
              </Button>
            </CardContent>
          </Card>
        ) : (
          <Tabs defaultValue="dashboard" className="space-y-4">
            <TabsList>
              <TabsTrigger value="dashboard">Dashboard</TabsTrigger>
              <TabsTrigger value="repositories">Repositories</TabsTrigger>
              <TabsTrigger value="methodology">Methodology</TabsTrigger>
            </TabsList>

            {/* Dashboard Tab */}
            <TabsContent value="dashboard" className="space-y-4">
              {/* Controls */}
              <Card>
                <CardContent className="pt-6">
                  <div className="flex flex-wrap items-center gap-4">
                    <div className="flex items-center gap-2">
                      <Label className="whitespace-nowrap">Time Range</Label>
                      <Popover open={rangePickerOpen} onOpenChange={onPopoverOpenChange}>
                        <PopoverTrigger asChild>
                          <Button variant="outline" role="combobox" className="justify-between font-normal min-w-[200px]">
                            <span className="flex items-center">
                              <CalendarIcon className="mr-2 h-4 w-4 text-muted-foreground" />
                              {getRangeLabel()}
                            </span>
                            <ChevronDown className="ml-2 h-4 w-4 text-muted-foreground" />
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-auto p-0" align="start">
                          <Calendar
                            mode="range"
                            selected={range}
                            onSelect={handleRangeSelect}
                            numberOfMonths={2}
                            captionLayout="dropdown"
                            startMonth={new Date(new Date().getFullYear() - 10, 0, 1)}
                            endMonth={new Date()}
                            defaultMonth={range?.from ?? new Date()}
                            disabled={{ after: new Date() }}
                          />
                          <div className="flex flex-wrap items-center gap-1.5 border-t p-2">
                            <span className="px-1 text-xs font-medium text-muted-foreground">Quick:</span>
                            {([
                              { value: "0", label: "All Time" },
                              { value: "month", label: "This Month" },
                              { value: "year", label: "This Year" },
                              { value: "7", label: "7d" },
                              { value: "30", label: "30d" },
                              { value: "90", label: "90d" },
                            ] as const).map((p) => (
                              <Button
                                key={p.value}
                                variant={timeRange === p.value ? "secondary" : "outline"}
                                size="sm"
                                className="h-7 px-2 text-xs"
                                onClick={() => selectPreset(p.value)}
                              >
                                {p.label}
                              </Button>
                            ))}
                          </div>
                        </PopoverContent>
                      </Popover>
                    </div>

                    <Button onClick={refreshStatistics} disabled={refreshing} title="Re-fetch latest data from GitHub (slower than switching ranges)">
                      <RefreshCw className={`mr-2 h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
                      Sync from GitHub
                    </Button>
                    <Button onClick={exportData} variant="outline" disabled={!selectedRepo || statistics.length === 0}>
                      <Download className="mr-2 h-4 w-4" />
                      Export
                    </Button>

                    <div className="flex items-center gap-2 ml-auto">
                      <Label className="whitespace-nowrap">Repository</Label>
                      <Select value={selectedRepo?.id} onValueChange={(value) => setSelectedRepo(repositories.find(r => r.id === value) || null)}>
                        <SelectTrigger className="min-w-[200px] max-w-[400px]">
                          <SelectValue placeholder="Select repository" />
                        </SelectTrigger>
                        <SelectContent>
                          {repositories.map((repo) => (
                            <SelectItem key={repo.id} value={repo.id}>
                              {repo.owner}/{repo.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {/* Date Range Display */}
                  <div className="flex items-center gap-2 text-sm text-muted-foreground pt-3 border-t mt-3">
                    <span className="font-medium">Date Range:</span>
                    <span className="text-foreground">{getFormattedDateRange()}</span>
                  </div>
                </CardContent>
              </Card>

              {/* Summary Stats */}
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Commits</CardTitle>
                    <GitCommit className="h-4 w-4 text-muted-foreground" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">{totalStats.totalCommits}</div>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">PRs</CardTitle>
                    <GitPullRequest className="h-4 w-4 text-muted-foreground" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">{totalStats.totalPRs}</div>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Reviews</CardTitle>
                    <MessageSquare className="h-4 w-4 text-muted-foreground" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">{totalStats.totalReviews}</div>
                    <div className="text-xs text-muted-foreground">{totalStats.totalValidReviews} valid</div>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Code Changes</CardTitle>
                    <GitCommit className="h-4 w-4 text-muted-foreground" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">
                      <span className="text-green-600">+{totalStats.totalAdditions.toLocaleString()}</span>
                      <span className="text-muted-foreground mx-1">/</span>
                      <span className="text-red-600">-{totalStats.totalDeletions.toLocaleString()}</span>
                    </div>
                  </CardContent>
                </Card>
              </div>

              {/* Statistics Table */}
              <Card>
                <CardHeader>
                  <CardTitle>User Statistics</CardTitle>
                  <CardDescription>
                    Showing {statistics.length} users for the selected time range
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {loading ? (
                    <div className="flex items-center justify-center py-8">
                      <RefreshCw className="h-8 w-8 animate-spin text-muted-foreground" />
                    </div>
                  ) : statistics.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-16">
                      <Users className="mb-4 h-16 w-16 text-muted-foreground" />
                      <p className="text-center text-muted-foreground">
                        No statistics available. Click Sync from GitHub to fetch data.
                      </p>
                    </div>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="sticky left-0 z-10 bg-card">User</TableHead>
                          <TableHead className="text-right">Commits</TableHead>
                          <TableHead className="text-right">PR Open</TableHead>
                          <TableHead className="text-right">PR Merged</TableHead>
                          <TableHead className="text-right">PR Closed</TableHead>
                          <TableHead className="text-right">Reviews</TableHead>
                          <TableHead className="text-right">Valid Reviews</TableHead>
                          <TableHead className="text-right">Approvals</TableHead>
                          <TableHead className="text-right">Merges</TableHead>
                          <TableHead className="text-right">Issues</TableHead>
                          <TableHead className="text-right text-green-600">+ Additions</TableHead>
                          <TableHead className="text-right text-red-600">- Deletions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {statistics.map((stat) => (
                          <TableRow key={stat.userId}>
                            <TableCell className="sticky left-0 z-10 bg-card">
                              <div className="flex items-center gap-3">
                                <Avatar>
                                  <AvatarImage src={stat.userAvatar || undefined} />
                                  <AvatarFallback>
                                    {stat.userName.charAt(0).toUpperCase()}
                                  </AvatarFallback>
                                </Avatar>
                                <div>
                                  <div className="font-medium">{stat.userName}</div>
                                  {stat.userRealName && (
                                    <div className="text-sm text-muted-foreground">
                                      {stat.userRealName}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </TableCell>
                            <TableCell className="text-right font-medium">
                              {stat.commitCount}
                            </TableCell>
                            <TableCell className="text-right">
                              <Badge variant="outline">{stat.prOpenCount}</Badge>
                            </TableCell>
                            <TableCell className="text-right">
                              <Badge variant="default">{stat.prMergedCount}</Badge>
                            </TableCell>
                            <TableCell className="text-right">
                              <Badge variant="secondary">{stat.prClosedCount}</Badge>
                            </TableCell>
                            <TableCell className="text-right">
                              <Badge variant="outline">{stat.reviewCount}</Badge>
                            </TableCell>
                            <TableCell className="text-right">
                              <Badge variant="outline">{stat.validReviewCount}</Badge>
                            </TableCell>
                            <TableCell className="text-right">
                              <Badge variant="outline">{stat.approvalCount}</Badge>
                            </TableCell>
                            <TableCell className="text-right">
                              <Badge variant="outline">{stat.mergeCount}</Badge>
                            </TableCell>
                            <TableCell className="text-right">
                              {stat.issueCount}
                            </TableCell>
                            <TableCell className="text-right font-medium text-green-600">
                              +{(stat.additions || 0).toLocaleString()}
                            </TableCell>
                            <TableCell className="text-right font-medium text-red-600">
                              -{(stat.deletions || 0).toLocaleString()}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            {/* Repositories Tab */}
            <TabsContent value="repositories" className="space-y-4">
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {repositories.map((repo) => (
                  <Card key={repo.id}>
                    <CardHeader>
                      <CardTitle className="flex items-center justify-between">
                        <span>{repo.owner}/{repo.name}</span>
                        <div className="flex gap-1">
                          {repo.hasToken ? (
                            <Badge variant="default" className="text-xs">Token</Badge>
                          ) : (
                            <Badge variant="outline" className="text-xs">No Token</Badge>
                          )}
                          {repo.isActive && (
                            <Badge variant="secondary" className="text-xs">Active</Badge>
                          )}
                        </div>
                      </CardTitle>
                      <CardDescription>
                        {new Date(repo.createdAt).toLocaleDateString()}
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      <div className="space-y-2">
                        <a
                          href={repo.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block text-sm text-blue-600 hover:underline dark:text-blue-400"
                        >
                          {repo.url}
                        </a>
                        <div className="flex gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => openEditRepoDialog(repo)}
                            className="flex-1"
                          >
                            <Settings className="mr-2 h-4 w-4" />
                            Edit
                          </Button>
                          <Button
                            variant="destructive"
                            size="sm"
                            onClick={() => deleteRepository(repo.id)}
                            className="flex-1"
                          >
                            <Trash2 className="mr-2 h-4 w-4" />
                            Delete
                          </Button>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </TabsContent>

            {/* Methodology Tab */}
            <TabsContent value="methodology" className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle>统计原理</CardTitle>
                  <CardDescription>
                    数据来源、API 调用与各指标的筛选/统计口径说明
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-6 text-sm leading-relaxed">
                  <section className="space-y-2">
                    <h3 className="text-base font-semibold">1. 数据来源（GitHub REST API）</h3>
                    <p className="text-muted-foreground">
                      点击 <span className="font-medium text-foreground">Sync from GitHub</span> 时，后端通过 GitHub REST API（<code className="rounded bg-muted px-1 py-0.5 text-xs">api.github.com</code>）拉取仓库原始数据并存入本地 SQLite（libsql）库，统计页面再从本地库实时聚合，不直接依赖 GitHub。
                    </p>
                    <ul className="ml-4 list-disc space-y-1 text-muted-foreground">
                      <li><code className="rounded bg-muted px-1 py-0.5 text-xs">GET /repos/{`{owner}/{repo}`}</code> — 仓库元信息</li>
                      <li><code className="rounded bg-muted px-1 py-0.5 text-xs">GET /repos/{`{owner}/{repo}`}/pulls</code> — PR 列表（按 createdAt 过滤时间范围）</li>
                      <li><code className="rounded bg-muted px-1 py-0.5 text-xs">GET /repos/{`{owner}/{repo}`}/pulls/{`{n}`}</code> — PR 详情，取 additions / deletions / <span className="font-medium text-foreground">merged_by</span>（合入人）</li>
                      <li><code className="rounded bg-muted px-1 py-0.5 text-xs">GET /repos/{`{owner}/{repo}`}/pulls/{`{n}`}/reviews</code> — Review 记录（state、submittedAt）</li>
                      <li><code className="rounded bg-muted px-1 py-0.5 text-xs">GET /repos/{`{owner}/{repo}`}/pulls/{`{n}`}/commits</code> — PR 内的提交（用于判断 review 后是否有修改）</li>
                      <li><code className="rounded bg-muted px-1 py-0.5 text-xs">GET /repos/{`{owner}/{repo}`}/commits</code> — 仓库提交记录</li>
                      <li><code className="rounded bg-muted px-1 py-0.5 text-xs">GET /repos/{`{owner}/{repo}`}/issues</code> — Issue 记录</li>
                    </ul>
                  </section>

                  <section className="space-y-2">
                    <h3 className="text-base font-semibold">2. 时间范围与日期绑定</h3>
                    <p className="text-muted-foreground">
                      每个指标绑定到其对应的<span className="font-medium text-foreground">生命周期事件日期</span>，而非统一的 PR 提出日期：
                    </p>
                    <ul className="ml-4 list-disc space-y-1 text-muted-foreground">
                      <li>PR Open → <code className="rounded bg-muted px-1 py-0.5 text-xs">createdAt</code>（提出日）</li>
                      <li>PR Merged → <code className="rounded bg-muted px-1 py-0.5 text-xs">mergedAt</code>（合入日）</li>
                      <li>PR Closed → <code className="rounded bg-muted px-1 py-0.5 text-xs">closedAt</code>（关闭日，未合入）</li>
                      <li>代码量（增/删行） → <code className="rounded bg-muted px-1 py-0.5 text-xs">mergedAt</code>（以实际落地为准）</li>
                      <li>Reviews → <code className="rounded bg-muted px-1 py-0.5 text-xs">submittedAt</code>（提交 review 日）</li>
                      <li>Commits → <code className="rounded bg-muted px-1 py-0.5 text-xs">commitDate</code>（提交日）</li>
                      <li>Issues → <code className="rounded bg-muted px-1 py-0.5 text-xs">createdAt</code>（提出日）</li>
                    </ul>
                    <p className="text-muted-foreground">
                      预设范围：<span className="font-medium text-foreground">All Time</span>（不过滤）、Last 7/30/90 天、<span className="font-medium text-foreground">This Month</span>（本月 1 日至今天）、<span className="font-medium text-foreground">This Year</span>（今年 1 月 1 日至今天）、<span className="font-medium text-foreground">Custom</span>（自定义起止）。
                    </p>
                  </section>

                  <section className="space-y-2">
                    <h3 className="text-base font-semibold">3. 各指标统计口径（按用户聚合）</h3>
                    <div className="space-y-2">
                      <div className="rounded-md border p-3">
                        <div className="font-medium">Commits</div>
                        <div className="text-muted-foreground">该用户提交的、<code className="rounded bg-muted px-1 py-0.5 text-xs">commitDate</code> 在时间范围内的 commit 数。</div>
                      </div>
                      <div className="rounded-md border p-3">
                        <div className="font-medium">PR Open / Merged / Closed</div>
                        <div className="text-muted-foreground">按 <span className="font-medium">PR 作者</span>归属。分别统计周期内提出（createdAt）/ 合入（mergedAt）/ 关闭未合入（closedAt，state=closed）的 PR 数。</div>
                      </div>
                      <div className="rounded-md border p-3">
                        <div className="font-medium">Reviews（意见数）</div>
                        <div className="text-muted-foreground">该用户提交的、state 为 <code className="rounded bg-muted px-1 py-0.5 text-xs">COMMENTED</code> 的 review 数（即实质性的代码评审意见，不含 APPROVED / CHANGES_REQUESTED）。</div>
                      </div>
                      <div className="rounded-md border p-3">
                        <div className="font-medium">Valid Reviews（有效意见数）</div>
                        <div className="text-muted-foreground">上述 COMMENTED 意见中，该 PR 在 review 之后<span className="font-medium">有新提交</span>的（commitDate &gt; submittedAt，按 prNumber 关联）——即意见促成了实际修改。</div>
                      </div>
                      <div className="rounded-md border p-3">
                        <div className="font-medium">Approvals（批准数）</div>
                        <div className="text-muted-foreground">该用户提交的、state 为 <code className="rounded bg-muted px-1 py-0.5 text-xs">APPROVED</code> 的 review 数。</div>
                      </div>
                      <div className="rounded-md border p-3">
                        <div className="font-medium">Merges（合入数）</div>
                        <div className="text-muted-foreground">按 <span className="font-medium">合入人（merger）</span>归属，而非 PR 作者。统计该用户点 merge 合入的、<code className="rounded bg-muted px-1 py-0.5 text-xs">mergedAt</code> 在周期内的 PR 数（取自 PR 详情的 <code className="rounded bg-muted px-1 py-0.5 text-xs">merged_by</code>）。</div>
                      </div>
                      <div className="rounded-md border p-3">
                        <div className="font-medium">Issues</div>
                        <div className="text-muted-foreground">该用户提出的、<code className="rounded bg-muted px-1 py-0.5 text-xs">createdAt</code> 在时间范围内的 issue 数。</div>
                      </div>
                      <div className="rounded-md border p-3">
                        <div className="font-medium">Additions / Deletions（代码量）</div>
                        <div className="text-muted-foreground">按 <span className="font-medium">PR 作者</span>归属，统计该用户作为作者、在周期内合入（<code className="rounded bg-muted px-1 py-0.5 text-xs">mergedAt</code> 在范围内）的 PR 的增/删行总和，绑定到合入日。仅合入的 PR 才计数（未合入的工作不计入代码量）。</div>
                      </div>
                    </div>
                  </section>

                  <section className="space-y-2">
                    <h3 className="text-base font-semibold">4. 数据更新</h3>
                    <p className="text-muted-foreground">
                      <span className="font-medium text-foreground">Sync from GitHub</span> 会重新从 GitHub 拉取并覆盖本地原始数据（较慢）；切换仓库 / 时间范围 / 自定义日期时则从本地库实时聚合（很快，无需联网）。CSV 导出复用同一套统计口径，文件名包含仓库与日期范围。
                    </p>
                  </section>
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        )}
      </main>

      {/* User Management Dialog */}
      <Dialog open={showUserManager} onOpenChange={setShowUserManager}>
        <DialogContent className="max-w-4xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Manage Users</DialogTitle>
            <DialogDescription>
              Associate GitHub users with real names
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>User</TableHead>
                  <TableHead>GitHub Login</TableHead>
                  <TableHead>Real Name</TableHead>
                  <TableHead>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((user) => (
                  <TableRow key={user.id}>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Avatar className="h-8 w-8">
                          <AvatarImage src={user.avatarUrl || undefined} />
                          <AvatarFallback>
                            {user.githubLogin.charAt(0).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                      </div>
                    </TableCell>
                    <TableCell className="font-medium">{user.githubLogin}</TableCell>
                    <TableCell>
                      {editingUser?.id === user.id ? (
                        <Input
                          value={userRealNameInput}
                          onChange={(e) => setUserRealNameInput(e.target.value)}
                          placeholder="Enter real name"
                          className="w-full"
                        />
                      ) : (
                        user.realName || "-"
                      )}
                    </TableCell>
                    <TableCell>
                      {editingUser?.id === user.id ? (
                        <div className="flex gap-2">
                          <Button size="sm" onClick={saveUserRealName}>
                            <Save className="h-4 w-4" />
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setEditingUser(null);
                              setUserRealNameInput("");
                            }}
                          >
                            Cancel
                          </Button>
                        </div>
                      ) : (
                        <Button size="sm" variant="outline" onClick={() => startEditUser(user)}>
                          <Edit className="h-4 w-4" />
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </DialogContent>
      </Dialog>

      {/* Edit Repository Dialog */}
      <Dialog open={showEditRepoDialog} onOpenChange={setShowEditRepoDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Repository</DialogTitle>
            <DialogDescription>
              Update repository settings for {editingRepo?.owner}/{editingRepo?.name}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label htmlFor="edit-token">GitHub Token</Label>
              <Input
                id="edit-token"
                type="password"
                placeholder={editingRepo?.hasToken ? "Token configured (enter to update)" : "Enter token to enable sync"}
                value={editRepoToken}
                onChange={(e) => setEditRepoToken(e.target.value)}
              />
              <p className="text-sm text-muted-foreground mt-1">
                {editingRepo?.hasToken ? "Leave empty to keep existing token" : "Required for sync to work"}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="edit-active"
                checked={editRepoActive}
                onChange={(e) => setEditRepoActive(e.target.checked)}
                className="h-4 w-4"
              />
              <Label htmlFor="edit-active">Active</Label>
            </div>
            <Button onClick={updateRepository} className="w-full">
              Save Changes
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
