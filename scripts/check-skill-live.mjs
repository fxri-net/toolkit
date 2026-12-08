// 本仓自举检查：已安装技能必须是指向真源的链接，且版本与真源一致。
// 只服务本仓（依赖仓库内 dist/cli.js 与 skills/ 真源），不随包分发。
import { execFileSync } from "node:child_process"
import { realpathSync } from "node:fs"
import { isAbsolute, join, relative } from "node:path"

const root = process.cwd()
let data
try {
  const raw = execFileSync(process.execPath, [join(root, "dist", "cli.js"), "skill", "status", "--format", "json"], {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  })
  data = JSON.parse(raw).data
} catch (error) {
  console.error(`⚠️ 技能真源检查无法读取 skill status：${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
}

const global = data?.global
if (!global || !Array.isArray(global.targets)) {
  console.error("⚠️ 技能真源检查未取到全局技能信息：先在仓库内运行 toolkit skill status 排查")
  process.exit(1)
}

const versions = global.skillVersions ?? {}
const sources = new Map((global.sources ?? []).map((source) => [source.name, source]))
const issues = []
for (const target of global.targets) {
  for (const item of target.items ?? []) {
    const where = `${target.dir}/${item.name}`
    if (item.state !== "link") {
      issues.push(`${where} 不是链接（state=${item.state}）：运行 toolkit skill install 改为软链，避免副本过期`)
      continue
    }
    const source = sources.get(item.source)
    if (!source) {
      issues.push(`${where} 的来源「${item.source}」未登记`)
      continue
    }
    let real
    try {
      real = realpathSync(join(target.dir, item.name))
    } catch {
      issues.push(`${where} 链接不可解析：运行 toolkit skill install 重建`)
      continue
    }
    const rel = relative(source.root, real)
    if (rel.startsWith("..") || isAbsolute(rel)) {
      issues.push(`${where} 指向 ${real}，不在来源根 ${source.root} 内：运行 toolkit skill install 重建`)
      continue
    }
    const expected = versions[item.name]
    if (expected && item.version !== expected) {
      issues.push(`${where} 版本 ${item.version} 与真源 ${expected} 不一致：运行 toolkit skill install 刷新`)
    }
  }
}

if (issues.length > 0) {
  console.error(`技能真源一致性检查未通过（${issues.length} 项）：`)
  for (const issue of issues) console.error(`- ${issue}`)
  process.exit(1)
}
console.log(`技能真源一致性：${global.targets.length} 个目标均指向真源且版本一致`)
