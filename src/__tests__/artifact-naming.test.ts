// 运行时产物命名契约的强制约束：kind 登记、命名语法、文档同步与禁止绕过模块自拼路径
import { describe, expect, it } from "vitest"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import {
  ARTIFACT_KINDS,
  artifactDir,
  artifactKinds,
  artifactMeta,
  contentKeyDir,
  entityName,
  entityDirPath,
  entityNameFromKey,
  hash12,
  isEntityName,
  isLegacyHistoryEntry,
  singletonPath,
  tempPath,
} from "../runtime-artifacts"

const srcRoot = fileURLToPath(new URL("..", import.meta.url))
const repoRoot = join(srcRoot, "..")

// 递归收集源码文件：排除测试与临时目录
function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      if (entry === "__tests__" || entry === "node_modules") continue
      out.push(...sourceFiles(full))
      continue
    }
    if (entry.endsWith(".ts")) out.push(full)
  }
  return out
}

const at = new Date(2026, 11, 4, 10, 15, 30)

describe("运行时产物命名契约", () => {
  it("kind 闭集字段合法且单例不冲突", () => {
    const seen = new Set<string>()
    for (const kind of artifactKinds()) {
      const spec = ARTIFACT_KINDS[kind]
      expect(["cache", "backup", "history", "state"]).toContain(spec.lifecycle)
      expect(["project", "user"]).toContain(spec.scope)
      expect(spec.dir).toMatch(/^[a-z0-9-]+(\/[a-z0-9-]+)?$/)
      if (spec.shape === "singleton") {
        expect(spec.singleton).toMatch(/^[a-z0-9-]+\.(json|md)$/)
        const key = `${spec.scope}:${spec.dir}/${spec.singleton}`
        expect(seen.has(key)).toBe(false)
        seen.add(key)
      }
    }
  })

  it("实体命名符合日期前缀契约", () => {
    const token = hash12("示例")
    expect(entityName("plan", token, at)).toBe(`20261204-${token}.md`)
    expect(entityName("history", token, at)).toBe(`20261204-101530-${token}.md`)
    expect(isEntityName(`20261204-${token}.json`)).toBe(true)
    expect(isEntityName(`20261204-101530-${token}.md`)).toBe(true)
    expect(isEntityName("任务甲.json")).toBe(false)
    expect(entityNameFromKey(`20261204-${token}`, "json")).toBe(`20261204-${token}.json`)
  })

  it("单例、内容键与临时文件落在登记目录", () => {
    const root = join(repoRoot, "临时根")
    expect(singletonPath(root, "plan-latest")).toBe(join(root, ".toolkit", "cache", "plan", "latest.json"))
    expect(artifactDir(root, "verify")).toBe(join(root, ".toolkit", "cache", "verify"))
    expect(contentKeyDir(root, "skill-source", "deadbeefdead")).toBe(
      join(root, ".toolkit", "cache", "skill-sources", "deadbeefdead"),
    )
    expect(tempPath(join(root, ".toolkit", "cache", "report"), "report")).toMatch(/\.tmp-report-[0-9a-f]{12}$/)
    expect(entityDirPath(root, "migration", hash12("backup"), at)).toBe(
      join(root, ".toolkit", "backup", "migration", `20261204-101530-${hash12("backup")}`),
    )
  })

  it("记录元数据头字段固定", () => {
    const meta = artifactMeta("verify", "task verify", at)
    expect(meta).toEqual({ schemaVersion: "1.0", kind: "verify", createdAt: at.toISOString(), source: "task verify" })
  })

  it("旧版历史过程档仅按前缀识别", () => {
    expect(isLegacyHistoryEntry("history-redo-20261204-101530.md")).toBe(true)
    expect(isLegacyHistoryEntry("20261204-101530-deadbeefdead.md")).toBe(false)
  })

  it("新增 kind 必须同步文档清单", () => {
    const doc = readFileSync(join(repoRoot, "docs", "guide", "git.md"), "utf8")
    const line = /已登记 kind：([^\n]+)/.exec(doc)?.[1] ?? ""
    for (const kind of artifactKinds()) expect(line).toContain(`\`${kind}\``)
  })

  it("禁止绕过模块直拼缓存 / 备份路径", () => {
    const offenders: string[] = []
    // init.ts 的 `.toolkit/cache/` 是 .gitignore 忽略片段，不是文件路径拼接
    const allowlist = ["runtime-artifacts.ts", "tasks/init.ts"]
    for (const file of sourceFiles(srcRoot)) {
      const rel = file.slice(srcRoot.length).replace(/\\/g, "/").replace(/^\//, "")
      if (allowlist.includes(rel)) continue
      const text = readFileSync(file, "utf8")
      if (/join\([^)]*"\.toolkit"\s*,\s*"(cache|backup)"/.test(text) || /"\.toolkit\/(cache|backup)\//.test(text)) {
        offenders.push(rel)
      }
    }
    expect(offenders).toEqual([])
  })
})
