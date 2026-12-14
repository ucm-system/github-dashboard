import { NextRequest, NextResponse } from "next/server";

/**
 * 可选鉴权。
 *
 * 之前所有页面和 API 都是公开的：任何人都能添加/删除仓库、触发同步、导出数据。
 * 这里加一层「配置了才生效」的保护：
 *   - DASHBOARD_API_TOKEN：请求头 `Authorization: Bearer <token>`（CronJob 用这个）；
 *   - DASHBOARD_AUTH_USER + DASHBOARD_AUTH_PASSWORD：HTTP Basic。
 * 两者都没配置时完全放行，不影响现有部署。
 *
 * /api/health 始终放行，供 k8s 探针使用。
 *
 * Next.js 16 把 middleware 改名为 proxy，这里用新的文件名与导出名。
 */
export function proxy(request: NextRequest) {
  const apiToken = process.env.DASHBOARD_API_TOKEN;
  const user = process.env.DASHBOARD_AUTH_USER;
  const password = process.env.DASHBOARD_AUTH_PASSWORD;

  if (!apiToken && !(user && password)) {
    return NextResponse.next();
  }

  if (request.nextUrl.pathname === "/api/health") {
    return NextResponse.next();
  }

  const auth = request.headers.get("authorization") ?? "";

  if (apiToken && auth === `Bearer ${apiToken}`) {
    return NextResponse.next();
  }

  if (user && password && auth.startsWith("Basic ")) {
    const decoded = atob(auth.slice(6));
    const separator = decoded.indexOf(":");
    if (separator > 0) {
      const providedUser = decoded.slice(0, separator);
      const providedPassword = decoded.slice(separator + 1);
      if (providedUser === user && providedPassword === password) {
        return NextResponse.next();
      }
    }
  }

  return new NextResponse("未授权", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="GitHub Dashboard"' },
  });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
