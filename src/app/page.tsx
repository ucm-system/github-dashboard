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
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { RefreshCw, Download, Trash2, Plus, GitBranch, MessageSquare, GitPullRequest, GitCommit, Users, Edit, Save, Moon, Sun, Settings, CheckCircle2, GitMerge } from "lucide-react";
import { toast } from "sonner";
import { useTheme } from "next-themes";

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

  // Custom date range
  const [timeRange, setTimeRange] = useState<string>("30");
  const [showCustomDateDialog, setShowCustomDateDialog] = useState(false);
  const [customStartDate, setCustomStartDate] = useState("");
  const [customEndDate, setCustomEndDate] = useState("");

  const handleTimeRangeChange = (value: string) => {
    if (value === "custom") {
      setShowCustomDateDialog(true);
    } else {
      setTimeRange(value);
    }
  };

  const applyCustomDateRange = () => {
    if (customStartDate && customEndDate) {
      setTimeRange("custom");
      setShowCustomDateDialog(false);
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
    if (selectedRepo && timeRange) {
      if (timeRange === "custom" && customStartDate && customEndDate) {
        loadStatisticsByDateRange(selectedRepo.id, customStartDate, customEndDate);
      } else if (timeRange !== "custom") {
        loadStatistics(selectedRepo.id, parseInt(timeRange));
      }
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

      if (timeRange === "custom" && customStartDate && customEndDate) {
        body.startDate = customStartDate;
        body.endDate = customEndDate;
      } else {
        body.days = parseInt(timeRange);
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
        if (timeRange === "custom" && customStartDate && customEndDate) {
          loadStatisticsByDateRange(selectedRepo.id, customStartDate, customEndDate);
        } else {
          loadStatistics(selectedRepo.id, parseInt(timeRange));
        }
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

      if (timeRange === "custom" && customStartDate && customEndDate) {
        url += `&startDate=${customStartDate}&endDate=${customEndDate}`;
      } else if (timeRange !== "custom") {
        url += `&days=${timeRange}`;
      }

      const response = await fetch(url);
      if (response.ok) {
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `statistics-${selectedRepo.name}-${Date.now()}.csv`;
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
        if (selectedRepo) {
          if (timeRange === "custom" && customStartDate && customEndDate) {
            loadStatisticsByDateRange(selectedRepo.id, customStartDate, customEndDate);
          } else {
            loadStatistics(selectedRepo.id, parseInt(timeRange));
          }
        }
      } else {
        toast.error(data.error || "Failed to update user");
      }
    } catch (error) {
      console.error("Failed to update user:", error);
      toast.error("Failed to update user");
    }
  };

  const getFormattedDateRange = () => {
    if (timeRange === "custom" && customStartDate && customEndDate) {
      return `${customStartDate} to ${customEndDate}`;
    }
    const dayCount = parseInt(timeRange);
    if (dayCount === 0) {
      return "All Time";
    }
    const endDate = new Date();
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - dayCount);
    return `${startDate.toISOString().split('T')[0]} to ${endDate.toISOString().split('T')[0]}`;
  };

  const calculateTotalStats = () => {
    return statistics.reduce(
      (acc, stat) => ({
        totalCommits: acc.totalCommits + stat.commitCount,
        totalPRs: acc.totalPRs + stat.prOpenCount + stat.prMergedCount + stat.prClosedCount,
        totalReviews: acc.totalReviews + stat.reviewCount,
        totalValidReviews: acc.totalValidReviews + (stat.validReviewCount || 0),
        totalApprovals: acc.totalApprovals + (stat.approvalCount || 0),
        totalMerges: acc.totalMerges + (stat.mergeCount || 0),
        totalIssues: acc.totalIssues + stat.issueCount,
        totalAdditions: acc.totalAdditions + (stat.additions || 0),
        totalDeletions: acc.totalDeletions + (stat.deletions || 0),
        totalUsers: statistics.length,
      }),
      {
        totalCommits: 0,
        totalPRs: 0,
        totalReviews: 0,
        totalValidReviews: 0,
        totalApprovals: 0,
        totalMerges: 0,
        totalIssues: 0,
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
            </TabsList>

            {/* Dashboard Tab */}
            <TabsContent value="dashboard" className="space-y-4">
              {/* Controls */}
              <Card>
                <CardContent className="pt-6">
                  <div className="flex flex-wrap items-center gap-4">
                    <div className="flex items-center gap-2">
                      <Label className="whitespace-nowrap">Time Range</Label>
                      <Select
                        value={timeRange === "custom" ? "custom" : timeRange}
                        onValueChange={handleTimeRangeChange}
                      >
                        <SelectTrigger className="w-[140px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="0">All Time</SelectItem>
                          <SelectItem value="7">Last 7 days</SelectItem>
                          <SelectItem value="30">Last 30 days</SelectItem>
                          <SelectItem value="90">Last 90 days</SelectItem>
                          <SelectItem value="custom">Custom...</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <Button onClick={refreshStatistics} disabled={refreshing}>
                      <RefreshCw className={`mr-2 h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
                      Refresh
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
              <div className="grid gap-4 md:grid-cols-3 lg:grid-cols-6 xl:grid-cols-9">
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
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Valid Reviews</CardTitle>
                    <CheckCircle2 className="h-4 w-4 text-muted-foreground" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">{totalStats.totalValidReviews}</div>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Approvals</CardTitle>
                    <CheckCircle2 className="h-4 w-4 text-muted-foreground" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">{totalStats.totalApprovals}</div>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Merges</CardTitle>
                    <GitMerge className="h-4 w-4 text-muted-foreground" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">{totalStats.totalMerges}</div>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Issues</CardTitle>
                    <Users className="h-4 w-4 text-muted-foreground" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">{totalStats.totalIssues}</div>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium text-green-600">Additions</CardTitle>
                    <GitCommit className="h-4 w-4 text-green-600" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-green-600">+{totalStats.totalAdditions.toLocaleString()}</div>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium text-red-600">Deletions</CardTitle>
                    <GitCommit className="h-4 w-4 text-red-600" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-red-600">-{totalStats.totalDeletions.toLocaleString()}</div>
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
                        No statistics available. Click "Refresh" to fetch data from GitHub.
                      </p>
                    </div>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>User</TableHead>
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
                            <TableCell>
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
          </Tabs>
        )}
      </main>

      {/* Custom Date Range Dialog */}
      <Dialog open={showCustomDateDialog} onOpenChange={setShowCustomDateDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Custom Date Range</DialogTitle>
            <DialogDescription>
              Select a custom date range for statistics
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label htmlFor="start-date">Start Date</Label>
              <Input
                id="start-date"
                type="date"
                value={customStartDate}
                onChange={(e) => setCustomStartDate(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="end-date">End Date</Label>
              <Input
                id="end-date"
                type="date"
                value={customEndDate}
                onChange={(e) => setCustomEndDate(e.target.value)}
              />
            </div>
            <Button
              onClick={applyCustomDateRange}
              disabled={!customStartDate || !customEndDate}
              className="w-full"
            >
              Apply
            </Button>
          </div>
        </DialogContent>
      </Dialog>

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
