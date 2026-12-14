// 让 Node 能直接运行 src/ 下的 TypeScript：
//   - 解析 "@/xxx" 别名（tsconfig paths）
//   - 补全省略的扩展名（源码里写的是 "./db" 而不是 "./db.ts"）
//
// Node 22.18+/24 自带类型擦除，无需 ts-node / tsx。
// 用法：node --import ./scripts/register-alias.mjs scripts/build-snapshot.mjs
export async function resolve(specifier, context, nextResolve) {
  if (specifier === "next/server") {
    // Next 的子路径导出在纯 Node 下需要显式后缀
    return nextResolve("next/server.js", context);
  }

  const candidates = [];

  if (specifier.startsWith("@/")) {
    candidates.push(new URL("../src/" + specifier.slice(2), import.meta.url).href);
  } else if (specifier.startsWith(".") && !/\.[a-z]+$/.test(specifier)) {
    candidates.push(new URL(specifier, context.parentURL).href);
  } else {
    return nextResolve(specifier, context);
  }

  for (const candidate of candidates) {
    for (const suffix of ["", ".ts", "/index.ts"]) {
      try {
        return await nextResolve(candidate + suffix, context);
      } catch {
        // 尝试下一个后缀
      }
    }
  }

  return nextResolve(specifier, context);
}
