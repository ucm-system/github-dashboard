# GitHub Dashboard

基于 Next.js 的 GitHub 代码统计看板系统，支持多仓库管理、定时同步、深色模式。

## 功能特性

- **多仓库管理** - 每个仓库可配置独立的 GitHub Token
- **多维度统计** - 提交、PR、Issue、Review、代码变更统计
- **定时同步** - Kubernetes CronJob 每日自动同步
- **深色模式** - 点击右上角 Sun/Moon 图标切换
- **数据导出** - 支持 CSV 格式导出

## 本地开发

```bash
cd frontend-sqlite
npm install
npm run dev
```

访问 <http://localhost:3000>

## 部署指南

### 1. 构建镜像

```bash
cd frontend-sqlite
docker build -t github-dashboard:latest .
```

只需要一个镜像！CronJob 使用 `curlimages/curl` 调用 API 触发同步。

### 2. Kubernetes 部署

```bash
kubectl apply -f k8s/deploy.yaml

# 查看部署状态
kubectl get all -n github-dashboard

# 查看 Pod 日志
kubectl logs -f deployment/github-dashboard -n github-dashboard

# 查看 CronJob 日志
kubectl logs -f job/github-dashboard-sync-xxx -n github-dashboard
```

### 3. 配置说明

修改 `k8s/deploy.yaml`：

```yaml
# ConfigMap
data:
  SYNC_DAYS: "30"              # 同步天数 (0 = 全量)
  # HTTP_PROXY: "http://proxy:8080"  # 代理配置
  # HTTPS_PROXY: "http://proxy:8080"

# CronJob
spec:
  schedule: "0 6 * * *"        # 每天 6:00

# hostPath
path: /mnt/private/app/github-dashboard  # 数据存储路径
```

### 4. 手动触发同步

```bash
# 通过 API 手动触发
curl -X POST http://localhost:3000/api/sync \
  -H "Content-Type: application/json" \
  -d '{"days": 30}'

# 全量同步
curl -X POST http://localhost:3000/api/sync \
  -H "Content-Type: application/json" \
  -d '{"fullSync": true}'
```

## 同步机制

| 方式 | 说明 |
|------|------|
| CronJob | 每天 6:00 自动调用 `/api/sync` |
| 手动 API | POST `/api/sync` 触发同步 |
| 页面按钮 | 点击 Refresh 按钮同步单个仓库 |

API `/api/sync` 会遍历所有 `isActive=true` 且有 Token 的仓库，同步其数据。

## CronJob 定时表达式

```yaml
schedule: "0 6 * * *"    # 每天 6:00
schedule: "0 */6 * * *"  # 每 6 小时
schedule: "0 2 * * 1"    # 每周一 2:00
schedule: "30 9 * * *"   # 每天 9:30
```

## 技术栈

- Next.js 16 + React 19 + Tailwind CSS 4
- SQLite (libsql) + Drizzle ORM
- Shadcn/UI + next-themes
- Kubernetes CronJob + curl

## License

MIT