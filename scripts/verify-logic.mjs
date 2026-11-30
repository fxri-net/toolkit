// 构建触发面纯函数：只有会影响 dist 的文件才算构建改动，供 verify.mjs 与单测共用
// 测试文件不参与 tsup 入口，改测试不重建；源码、构建配置与 tsconfig 仍触发
export const BUILD_TOUCH_FILES = new Set(["package.json", "pnpm-lock.yaml", "tsup.config.ts", "tsup.dev.config.ts"])

// 测试路径：任意层级的 __tests__ 目录，或 *.test.ts 文件
export function isTestPath(name) {
  return name.startsWith("src/__tests__/") || name.includes("/__tests__/") || name.endsWith(".test.ts")
}

// 单个改动文件是否触发构建
export function touchesBuild(name) {
  if (name.startsWith("src/")) return !isTestPath(name)
  if (BUILD_TOUCH_FILES.has(name)) return true
  return /^tsconfig[^/]*\.json$/.test(name)
}

// 环境抖动特征：Windows 文件占用、杀软扫描与并行负载造成的瞬时失败，重试一次通常即过。
// 只匹配明确的系统级错误；断言失败、类型错误与普通退出码不在其列，避免把真实缺陷当抖动放过
const TRANSIENT_PATTERNS = [
  /EPERM/,
  /EBUSY/,
  /ETXTBSY/,
  /EACCES/,
  /operation not permitted/i,
  /resource busy/i,
  /being used by another process/i,
  /Test timed out/i,
]

/**
 * 判断失败输出是否属于环境抖动。
 * @param {string} output 失败的 stdout 与 stderr 合并文本
 * @return {boolean} true 表示可以重试一次
 */
export function isTransientFailure(output) {
  return TRANSIENT_PATTERNS.some((pattern) => pattern.test(output))
}
