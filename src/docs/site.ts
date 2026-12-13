// 文档站探测：只有真实站点标记才进入导航 / 产物检查，普通 docs/ 目录直接跳过
import { existsSync } from "node:fs"
import { join } from "node:path"
import { readTextFile } from "../read-text"

export type DocsSiteReason = "no-dir" | "no-site" | "site"

export interface DocsSiteState {
  present: boolean
  reason: DocsSiteReason
}

// 判定顺序：.vitepress 目录、已接入的 site-nav.json、docs/package.json 的 vitepress 依赖
export function detectDocsSite(docsDir: string): DocsSiteState {
  if (!existsSync(docsDir)) return { present: false, reason: "no-dir" }
  if (existsSync(join(docsDir, ".vitepress"))) return { present: true, reason: "site" }
  if (existsSync(join(docsDir, "site-nav.json"))) return { present: true, reason: "site" }
  const packageFile = join(docsDir, "package.json")
  if (existsSync(packageFile)) {
    try {
      const packageJson = JSON.parse(readTextFile(packageFile)) as {
        dependencies?: Record<string, unknown>
        devDependencies?: Record<string, unknown>
      }
      if (packageJson.dependencies?.vitepress || packageJson.devDependencies?.vitepress) {
        return { present: true, reason: "site" }
      }
    } catch {
      // package.json 损坏不视为站点标记，交给调用方按未检测到站点跳过
    }
  }
  return { present: false, reason: "no-site" }
}
