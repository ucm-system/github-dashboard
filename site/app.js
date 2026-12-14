// 静态快照页面：读取同目录的 data.json（由 CI 用 secret token 生成）并渲染。
// 无第三方依赖，不发起任何外部请求。
(() => {
  const COLUMNS = [
    { key: "commitCount", label: "Commits" },
    { key: "prOpenedCount", label: "PR 提出" },
    { key: "prMergedCount", label: "PR 合入" },
    { key: "prClosedCount", label: "PR 关闭" },
    { key: "reviewCount", label: "评审意见" },
    { key: "selfReviewCount", label: "自评" },
    { key: "validReviewCount", label: "意见后有改动" },
    { key: "approvalCount", label: "批准" },
    { key: "inlineCommentCount", label: "行内评论" },
    { key: "mergeCount", label: "执行合入" },
    { key: "issueCount", label: "Issues" },
    { key: "additions", label: "+ 新增行" },
    { key: "deletions", label: "- 删除行" },
  ];

  const TOTALS_KEY = {
    commitCount: "commits",
    prOpenedCount: "prOpened",
    prMergedCount: "prMerged",
    prClosedCount: "prClosed",
    reviewCount: "reviews",
    selfReviewCount: "selfReviews",
    validReviewCount: "validReviews",
    approvalCount: "approvals",
    inlineCommentCount: "inlineComments",
    mergeCount: "merges",
    issueCount: "issues",
    additions: "additions",
    deletions: "deletions",
  };

  const SERIES = [
    { key: "commits", label: "Commits", color: "var(--series-1)" },
    { key: "prMerged", label: "PR 合入", color: "var(--series-2)" },
    { key: "prOpened", label: "PR 提出", color: "var(--series-3)" },
    { key: "reviews", label: "评审意见", color: "var(--series-4)" },
  ];

  const state = { data: null, sort: "commitCount", dir: "desc", query: "" };

  const $ = (id) => document.getElementById(id);
  const num = (v) => (v === null || v === undefined ? "-" : Number(v).toLocaleString("zh-CN"));

  function formatDuration(seconds) {
    if (seconds === null || seconds === undefined) return "-";
    if (seconds < 60) return `${Math.round(seconds)} 秒`;
    if (seconds < 3600) return `${(seconds / 60).toFixed(1)} 分钟`;
    if (seconds < 86400) return `${(seconds / 3600).toFixed(1)} 小时`;
    return `${(seconds / 86400).toFixed(1)} 天`;
  }

  function show(id) {
    $(id).hidden = false;
  }

  function renderHeader(data) {
    const link = $("repo-link");
    link.textContent = `${data.repository.owner}/${data.repository.name}`;
    link.href = data.repository.url;

    $("generated").textContent = `生成于 ${new Date(data.generatedAt).toLocaleString("zh-CN")}`;
    $("range").textContent = `统计区间 ${data.range.from} ~ ${data.range.to}（${data.range.timezone}）`;
    $("footer").textContent =
      `本页面由 GitHub Actions 每 6 小时用只读 token 重新生成；` +
      `token 只存在于 Actions secret，不会出现在页面或数据文件里。`;
    show("notice");
  }

  function renderKpis(data) {
    const t = data.totals;
    const coverage =
      data.flow.reviewCoverage === null ? "-" : `${Math.round(data.flow.reviewCoverage * 100)}%`;

    const cards = [
      { label: "Commits", value: num(t.commits) },
      {
        label: "PR 提出",
        value: num(t.prOpened),
        extra: `合入 ${t.prMerged} · 关闭 ${t.prClosed}`,
      },
      {
        label: "评审意见",
        value: num(t.reviews),
        extra: `批准 ${t.approvals} · 行内评论 ${t.inlineComments}`,
      },
      {
        label: "评审覆盖率",
        value: coverage,
        extra: `${data.flow.reviewedMergedCount}/${data.flow.mergedPrCount} 个合入 PR 有人工评审`,
      },
      {
        label: "代码变更",
        value: `<span class="positive">+${num(t.additions)}</span> / <span class="negative">-${num(
          t.deletions
        )}</span>`,
        extra: "含生成文件，仅供参考",
      },
      { label: "贡献者", value: num(t.users) },
    ];

    $("kpis").innerHTML = cards
      .map(
        (c) => `<div class="kpi">
          <div class="label">${c.label}</div>
          <div class="value">${c.value}</div>
          ${c.extra ? `<div class="extra">${c.extra}</div>` : ""}
        </div>`
      )
      .join("");
    show("kpis");
  }

  function renderTrend(data) {
    const points = data.trends || [];
    if (points.length === 0) return;

    const bucket = { day: "按日", week: "按周", month: "按月" }[data.meta.bucket] || "";
    $("trend-bucket").textContent = `${bucket}聚合`;

    const width = 900;
    const height = 260;
    const pad = { top: 12, right: 12, bottom: 24, left: 36 };
    const max = Math.max(
      1,
      ...points.flatMap((p) => SERIES.map((s) => Number(p[s.key] || 0)))
    );

    const x = (i) =>
      pad.left + (i / Math.max(1, points.length - 1)) * (width - pad.left - pad.right);
    const y = (v) => height - pad.bottom - (v / max) * (height - pad.top - pad.bottom);

    const grid = [0, 0.5, 1]
      .map((r) => {
        const value = Math.round(max * r);
        const yy = y(value);
        return `<line x1="${pad.left}" x2="${width - pad.right}" y1="${yy}" y2="${yy}" stroke="var(--border)" stroke-dasharray="3 3"/>
                <text x="${pad.left - 6}" y="${yy + 4}" font-size="10" fill="var(--muted)" text-anchor="end">${value}</text>`;
      })
      .join("");

    const lines = SERIES.map((s) => {
      const d = points
        .map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(Number(p[s.key] || 0)).toFixed(1)}`)
        .join(" ");
      return `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2"/>`;
    }).join("");

    const first = points[0].date;
    const last = points[points.length - 1].date;

    $("trend").innerHTML = `<svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" role="img" aria-label="活动量趋势">
      ${grid}${lines}
      <text x="${pad.left}" y="${height - 6}" font-size="10" fill="var(--muted)">${first}</text>
      <text x="${width - pad.right}" y="${height - 6}" font-size="10" fill="var(--muted)" text-anchor="end">${last}</text>
    </svg>`;

    $("legend").innerHTML = SERIES.map(
      (s) => `<span><span class="swatch" style="background:${s.color}"></span>${s.label}</span>`
    ).join("");

    show("trend-card");
  }

  function renderFlow(data) {
    const f = data.flow;
    const items = [
      {
        label: "Cycle time p50",
        value: formatDuration(f.cycleTimeP50),
        extra: `p90 ${formatDuration(f.cycleTimeP90)}`,
      },
      {
        label: "首次人工评审 p50",
        value: formatDuration(f.timeToFirstReviewP50),
        extra: `p90 ${formatDuration(f.timeToFirstReviewP90)}`,
      },
      {
        label: "评审覆盖率",
        value: f.reviewCoverage === null ? "-" : `${Math.round(f.reviewCoverage * 100)}%`,
        extra: `${f.reviewedMergedCount}/${f.mergedPrCount} 个合入 PR`,
      },
      { label: "滞留 PR", value: String(f.stalePrCount), extra: "仍 open 且 14 天无更新" },
      {
        label: "PR 大小分布",
        value: `S ${f.prSizeBuckets.S} · M ${f.prSizeBuckets.M}`,
        extra: `L ${f.prSizeBuckets.L} · XL ${f.prSizeBuckets.XL}`,
      },
    ];

    $("flow").innerHTML = items
      .map(
        (i) => `<div class="item">
          <div class="label">${i.label}</div>
          <div class="value">${i.value}</div>
          <div class="extra muted">${i.extra}</div>
        </div>`
      )
      .join("");
    show("flow-card");
  }

  function renderTable() {
    const data = state.data;
    if (!data) return;

    const query = state.query.trim().toLowerCase();
    const users = data.users
      .filter(
        (u) =>
          !query ||
          u.userName.toLowerCase().includes(query) ||
          (u.userRealName || "").toLowerCase().includes(query)
      )
      .sort((a, b) => {
        const av = Number(a[state.sort] || 0);
        const bv = Number(b[state.sort] || 0);
        if (av === bv) return a.userName.localeCompare(b.userName);
        return state.dir === "asc" ? av - bv : bv - av;
      });

    $("user-count").textContent = `共 ${users.length} 人 · 点击表头排序`;

    $("thead").innerHTML = `<tr>
      <th scope="col">#</th>
      <th scope="col">用户</th>
      ${COLUMNS.map(
        (c) =>
          `<th scope="col" data-key="${c.key}" aria-sort="${
            state.sort === c.key ? (state.dir === "asc" ? "ascending" : "descending") : "none"
          }">${c.label}</th>`
      ).join("")}
    </tr>`;

    $("tbody").innerHTML = users
      .map(
        (u, i) => `<tr>
          <td>${i + 1}</td>
          <td>${u.userName}${u.userRealName ? ` <span class="muted">${u.userRealName}</span>` : ""}</td>
          ${COLUMNS.map((c) => {
            const value = Number(u[c.key] || 0);
            if (c.key === "additions") return `<td class="positive">+${num(value)}</td>`;
            if (c.key === "deletions") return `<td class="negative">-${num(value)}</td>`;
            return `<td>${num(value)}</td>`;
          }).join("")}
        </tr>`
      )
      .join("");

    $("tfoot").innerHTML = `<tr>
      <td></td>
      <td>合计（${data.totals.users} 人）</td>
      ${COLUMNS.map((c) => {
        const value = Number(data.totals[TOTALS_KEY[c.key]] || 0);
        if (c.key === "additions") return `<td class="positive">+${num(value)}</td>`;
        if (c.key === "deletions") return `<td class="negative">-${num(value)}</td>`;
        return `<td>${num(value)}</td>`;
      }).join("")}
    </tr>`;

    const q = data.quality;
    const notes = [];
    if (q.botsHidden > 0) notes.push(`已隐藏 ${q.botsHidden} 个 bot 账号`);
    if (q.selfReviewsHidden > 0) notes.push(`已隐藏 ${q.selfReviewsHidden} 条自评`);
    if (q.unlinkedCommits > 0) notes.push(`${q.unlinkedCommits} 个未关联作者的 commit`);
    if (q.missingMergedBy > 0) notes.push(`${q.missingMergedBy} 个 PR 缺少合入人`);
    $("quality").textContent = notes.length > 0 ? `数据质量：${notes.join(" · ")}` : "";

    show("table-card");
    show("method-card");
  }

  function bindEvents() {
    $("thead").addEventListener("click", (event) => {
      const th = event.target.closest("th[data-key]");
      if (!th) return;
      const key = th.dataset.key;
      if (state.sort === key) {
        state.dir = state.dir === "asc" ? "desc" : "asc";
      } else {
        state.sort = key;
        state.dir = "desc";
      }
      renderTable();
    });

    $("search").addEventListener("input", (event) => {
      state.query = event.target.value;
      renderTable();
    });
  }

  async function load() {
    try {
      const res = await fetch("./data.json", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      state.data = data;

      renderHeader(data);
      renderKpis(data);
      renderTrend(data);
      renderFlow(data);
      renderTable();
      $("loading").hidden = true;
    } catch (error) {
      $("loading").textContent = `数据加载失败：${error.message}（快照可能尚未生成）`;
    }
  }

  bindEvents();
  load();
})();
