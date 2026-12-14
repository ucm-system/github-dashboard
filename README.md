# GitHub Dashboard

基于 Next.js 的 GitHub 贡献看板：多仓库管理、增量同步、活动量与评审流程指标、CSV 导出。

## 功能特性

- **多仓库管理** — 每个仓库独立配置 GitHub Token（加密存储）
- **口径 v2 指标** — commits、PR 提出/合入/关闭、评审意见、批准、行内评论、执行合入、issue、代码变更
- **流程指标** — cycle time、首次人工评审、评审覆盖率、滞留 PR、PR 大小分布
- **默认排除** self-review 与 bot 账号，界面提供开关并提示"已隐藏 N 条"
- **增量同步** — GraphQL 批量 + `updated_at` 游标 + ETag 条件请求 + 限流退避
- **异步同步任务** — 立即返回 jobId，页面轮询阶段与计数
- **数据新鲜度** — 上次同步时间、数据覆盖区间、过期提示、数据质量徽标
- **下钻** — 点击用户查看 PR / 评审 / commit 明细
- **深色模式、响应式、CSV 导出、URL 状态**

指标定义集中在 `src/lib/metrics/registry.ts`，页面表格、CSV、统计口径页共用同一份。

## 本地开发

```bash
cd frontend-sqlite
npm install
npm run dev
```

访问 <http://localhost:3000>（端口被占用时 Next 会自动换端口）。

类型检查与构建：

```bash
npm run ts-check
npm run lint
npm run build
```

## 环境变量

| 变量 | 说明 |
|---|---|
| `DB_PATH` | SQLite 文件路径，默认 `github-dashboard.db` |
| `DASHBOARD_TZ` | 统计区间时区，默认 `Asia/Shanghai` |
| `TOKEN_ENCRYPTION_KEY` | 仓库 token 的 AES-256-GCM 密钥（64 位 hex 或任意字符串）。未配置时 token 明文存储并告警 |
| `DASHBOARD_AUTH_USER` / `DASHBOARD_AUTH_PASSWORD` | 可选 Basic 认证 |
| `DASHBOARD_API_TOKEN` | 可选 Bearer token（CronJob 用） |
| `HTTPS_PROXY` / `HTTP_PROXY` / `SSL_VERIFY` | 代理与证书校验 |

鉴权变量全部留空时不做任何访问控制（保持原有行为）。

## 同步机制

| 方式 | 说明 |
|---|---|
| CronJob | 每天 6:00 调用 `POST /api/sync`，默认增量 |
| 手动 API | `POST /api/sync`，可指定 `repositoryId` 与 `mode` |
| 页面按钮 | 看板右上角「同步」；仓库页可单独增量同步或全量回填 |

```bash
# 增量同步（按 updated_at 游标推进）
curl -X POST http://localhost:3000/api/sync \
  -H "Content-Type: application/json" \
  -d '{"mode":"incremental"}'

# 全量回填（重新枚举全部 PR）
curl -X POST http://localhost:3000/api/sync \
  -H "Content-Type: application/json" \
  -d '{"mode":"full"}'

# 查询进度
curl "http://localhost:3000/api/sync/status?jobId=<jobId>"
```

同步会写 `sync_runs` 并更新仓库的 `last_synced_at` / `pr_cursor` / 状态；失败时记录错误，不影响已有数据。

## API

| 接口 | 说明 |
|---|---|
| `GET /api/statistics?repositoryId=&from=&to=` | 区间统计（也支持 `days=N`，`days=0` 为全部时间） |
| `GET /api/export?repositoryId=&from=&to=&format=csv` | CSV 导出 |
| `POST /api/sync` | 触发同步任务 |
| `GET /api/sync/status` | 任务进度、仓库同步状态、最近的同步记录 |
| `GET /api/users/[id]/activity?repositoryId=&from=&to=` | 用户明细 |
| `GET /api/health` | 健康检查（不受鉴权保护） |

统计接口可选参数：`includeBots`、`includeSelfReviews`（默认 0）、`trends`、`previous`（默认 1）。

## 数据库迁移

`src/storage/database/migrations.ts` 按版本顺序执行，用 `PRAGMA user_version` 记录已应用版本，
应用启动时自动迁移。所有变更都是增量（新增列/表/索引），回滚只需还原数据库文件备份。

## 部署

```bash
cd frontend-sqlite
docker build -t github-dashboard:latest .
kubectl apply -f k8s/deploy.yaml
```

CronJob 使用 `curlimages/curl` 调用 API 触发同步；探针指向 `/api/health`。

## 技术栈

- Next.js 16 + React 19 + Tailwind CSS 4
- SQLite (libsql) + Drizzle ORM + 版本化迁移
- Shadcn/UI + Recharts + next-themes
- GitHub GraphQL + REST API
- Kubernetes CronJob + curl

## License

MIT
