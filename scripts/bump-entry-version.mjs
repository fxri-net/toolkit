#!/usr/bin/env node
// 入口壳版本半自动抬升：正文变化时把 ENTRY_VERSION 次版本 +1，并刷新模板快照
// 结构或协议变更（主版本）仍需人工改：脚本只做「文案变更」这一档
// 幂等：已相对发布基线递增过则跳过 +1，只刷新快照；--force 强制递增
// --no-bump 只刷新快照、不改版本，用于初始化或回填
import { execSync, execFileSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { resolveReleaseBaseline } from "./version-baseline.mjs"

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const formatFile = join(root, "src", "conventions", "format.ts")
const versionRe = /export const ENTRY_VERSION: EntryVersion = \{ major: (\d+), minor: (\d+) \}/

// 从文本取入口壳版本：两段式
function readEntryVersion(text) {
  const matched = versionRe.exec(text)
  return matched ? `${matched[1]}.${matched[2]}` : null
}

const current = readEntryVersion(readFileSync(formatFile, "utf8"))
if (!current) {
  console.error("未找到 ENTRY_VERSION 常量，无法抬版本")
  process.exit(1)
}

// 发布基线：已递增过则跳过（不含 --no-bump / --force）
const force = process.argv.includes("--force")
const noBump = process.argv.includes("--no-bump")
const baseline = resolveReleaseBaseline(root)
for (const warning of baseline.warnings) console.warn(`⚠️ ${warning}`)
let baseVersion = null
if (baseline.ref) {
  try {
    baseVersion = readEntryVersion(execFileSync("git", ["show", `${baseline.ref}:src/conventions/format.ts`], { cwd: root, encoding: "utf8" }))
  } catch {
    baseVersion = null
  }
}
const alreadyBumped = Boolean(baseVersion && baseVersion !== current)

if (!noBump) {
  if (alreadyBumped && !force) {
    console.log(`入口壳版本 ${current} 已相对发布基线 ${baseline.ref}（${baseVersion}）递增，跳过 +1；只刷新快照（--force 可强制）`)
  } else {
    const matched = versionRe.exec(readFileSync(formatFile, "utf8"))
    const nextMinor = Number(matched[2]) + 1
    writeFileSync(
      formatFile,
      readFileSync(formatFile, "utf8").replace(versionRe, `export const ENTRY_VERSION: EntryVersion = { major: ${matched[1]}, minor: ${nextMinor} }`),
      "utf8",
    )
    console.log(`入口壳版本抬至 v${matched[1]}.${nextMinor}`)
  }
}

// 快照由真实实现渲染后写入，脚本不复制模板拼装逻辑
execSync("pnpm exec vitest run src/__tests__/entry-shell.test.ts -u", { cwd: root, stdio: "inherit" })
