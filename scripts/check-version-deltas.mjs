// 版本增量检查：拦截跳级、同批次重复递增、内容变未升版与镜像不一致
// 只报不改；退出码 1 表示存在 error。用法：
//   node scripts/check-version-deltas.mjs             # 工作区对比 HEAD
//   node scripts/check-version-deltas.mjs --base <ref> # 工作区对比指定基线
//   node scripts/check-version-deltas.mjs --range <base>..HEAD
//   node scripts/check-version-deltas.mjs --last-tag   # 最近发布标签到工作区
// CI 设置 VERIFY_DIFF_BASE 时自动按区间检查。
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import {
  MARKER_CHECKS,
  RULES_ANCHOR,
  SKILL_TABLE_FILES,
  buildVersionSurfaces,
  jsonField,
} from "./version-surfaces.mjs"

const root = process.cwd()
const args = process.argv.slice(2)
const has = (name) => args.includes(name)
const valueOf = (name) => {
  const index = args.indexOf(name)
  return index >= 0 ? args[index + 1] : undefined
}

const errors = []
const warnings = []
const fail = (surface, where, message) => errors.push(`${surface}｜${where}｜${message}`)
const warn = (surface, where, message) => warnings.push(`${surface}｜${where}｜${message}`)

// git 命令封装：失败时返回 null，由调用方按缺失处理
function git(...params) {
  try {
    return execFileSync("git", params, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).replace(/\r\n/g, "\n")
  } catch {
    return null
  }
}
function readAt(rev, file) {
  if (rev === null) {
    const full = join(root, file)
    return existsSync(full) ? readFileSync(full, "utf8").replace(/\r\n/g, "\n") : null
  }
  return git("show", `${rev}:${file}`)
}
function commitLabel(rev) {
  if (rev === null) return "工作区"
  const line = git("show", "-s", "--format=%h%x09%s", rev)?.trim()
  return line ? line.replace("\t", " ") : rev.slice(0, 8)
}
function isGitRepo() {
  return git("rev-parse", "--is-inside-work-tree")?.trim() === "true"
}

// 版本解析与单步判定
function versionParts(version) {
  return String(version)
    .replace(/^v/, "")
    .split(".")
    .map((part) => Number(part))
}
function sameVersion(left, right) {
  return versionParts(left).join(".") === versionParts(right).join(".")
}
function legalStep(from, to, width) {
  const a = versionParts(from)
  const b = versionParts(to)
  while (a.length < width) a.push(0)
  while (b.length < width) b.push(0)
  if (width === 2) {
    if (b[0] === a[0] + 1 && b[1] === 0) return true
    if (b[0] === a[0] && b[1] === a[1] + 1) return true
    return false
  }
  if (b[0] === a[0] + 1 && b.slice(1).every((part) => part === 0)) return true
  if (b[0] === a[0] && b[1] === a[1] + 1 && b.slice(2).every((part) => part === 0)) return true
  if (b[0] === a[0] && b[1] === a[1] && b[2] === a[2] + 1) return true
  return false
}

// 版本字段读取：技能返回双写位，其余返回字符串
function readSurfaceVersion(surface, rev) {
  const text = readAt(rev, surface.source)
  if (text === null) return null
  if (surface.format === "skill") {
    const frontmatter = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? ""
    const version = /^[ \t]+version:[ \t]*"([^"]+)"/m.exec(frontmatter)?.[1] ?? null
    const body = /^> 本技能版本 ([^\s（(]+)/m.exec(text)?.[1] ?? null
    return { version, body }
  }
  return surface.extract(text)
}
function versionText(value) {
  return typeof value === "string" ? value : value?.version ?? null
}

// 去掉版本值后的正文：判断「仅版本行变化」不算内容变化
function stripSkillVersion(text) {
  return text
    .replace(/^([ \t]+version:[ \t]*)"[^"]*"/m, '$1""')
    .replace(/^(> 本技能版本 )([^\s（(]+)/m, "$1")
}
function stripConstantVersion(text, symbol) {
  if (!symbol) return text
  return text.replace(new RegExp(`(${symbol}\\s*(?::[^=\\n]+)?=\\s*)("[^"]*"|\\{[^}]*\\}|\\d+)`), '$1""')
}

// 改动路径：提交用 diff-tree，工作区用 diff + 未跟踪
function changedPaths(fromRev, toRev, paths) {
  if (toRev === null) {
    const diff = git("diff", "--name-only", fromRev, "--", ...paths)
    const untracked = git("ls-files", "--others", "--exclude-standard", "--", ...paths)
    return `${diff ?? ""}\n${untracked ?? ""}`.split("\n").filter(Boolean)
  }
  const diff = git("diff-tree", "--no-commit-id", "--name-only", "-r", toRev, "--", ...paths)
  return (diff ?? "").split("\n").filter(Boolean)
}

// 内容是否发生实质变化：仅版本行变化不算
// 兼容性产物是否变化：只对显式登记 warnContent 的面提示版本未递增
function warnContentChanged(surface, fromRev, toRev) {
  const paths = surface.warnContent ?? []
  if (paths.length === 0) return false
  return changedPaths(fromRev, toRev, paths).length > 0
}

function contentChanged(surface, fromRev, toRev) {
  const paths = surface.content ?? [surface.source]
  const changed = changedPaths(fromRev, toRev, paths)
  if (changed.length === 0) return false
  if (surface.format === "skill") {
    if (changed.some((file) => !file.endsWith("/SKILL.md"))) return true
    const before = readAt(fromRev, surface.source)
    const after = readAt(toRev, surface.source)
    return before !== null && after !== null && stripSkillVersion(before) !== stripSkillVersion(after)
  }
  // 只有源文件变化时，去掉版本值再比较；其他内容文件变化直接算变化
  const sourceChanged = changed.some((file) => file === surface.source)
  const otherChanged = changed.some((file) => file !== surface.source)
  if (otherChanged) return true
  if (!sourceChanged) return false
  const before = readAt(fromRev, surface.source)
  const after = readAt(toRev, surface.source)
  return before !== null && after !== null && stripConstantVersion(before, surface.symbol) !== stripConstantVersion(after, surface.symbol)
}

// 技能表版本列
function tableVersions(text) {
  const rows = new Map()
  let state = "seek"
  let versionCol = -1
  for (const line of text.split("\n")) {
    if (state === "seek") {
      if (/^\|\s*技能\s*\|/.test(line)) state = "split"
      continue
    }
    if (state === "split") {
      state = "rows"
      const header = line.split("|").slice(1, -1).map((cell) => cell.trim())
      const skillCol = header.findIndex((cell) => /技能|^name$|^skill$/i.test(cell))
      versionCol = skillCol >= 0 ? header.findIndex((cell) => /版本|version/i.test(cell)) : -1
      continue
    }
    if (!line.startsWith("|")) break
    const cells = line.split("|").slice(1, -1).map((cell) => cell.trim())
    const name = /(fxri-[a-z0-9-]+)/.exec(cells[0] ?? "")?.[1]
    if (name) rows.set(name, cells[versionCol >= 0 ? versionCol : 1] ?? "")
  }
  return rows
}

// 镜像一致性：最终树 / 工作区
function checkMirrors(surfaces, finalRev) {
  const where = finalRev === null ? "工作区" : commitLabel(finalRev)
  for (const surface of surfaces) {
    if (surface.kind === "timestamp") continue
    const value = readSurfaceVersion(surface, finalRev)
    const version = versionText(value)
    if (!version) continue
    if (surface.format === "skill" && value.body !== value.version) {
      fail(surface.label, where, `双写位不一致：frontmatter ${value.version} / 正文 ${value.body}`)
    }
    for (const mirror of surface.mirrors ?? []) {
      const text = readAt(finalRev, mirror.file)
      if (text === null) continue
      if (mirror.kind === "pattern") {
        const found = new RegExp(mirror.pattern).exec(text)?.[1] ?? null
        if (found !== version) fail(surface.label, mirror.file, `版本 ${found ?? "无"} ≠ ${version}`)
      } else if (mirror.kind === "contains") {
        if (!text.includes(mirror.text(version))) fail(surface.label, mirror.file, `未登记版本 ${version}`)
      } else if (mirror.kind === "json") {
        const found = jsonField(text, mirror.field)
        if (found !== version) fail(surface.label, mirror.file, `${mirror.field} ${found ?? "无"} ≠ ${version}`)
      } else if (mirror.kind === "ruleTable") {
        const latest = [...text.matchAll(new RegExp(`\\| \`${mirror.command}\` \\| ([0-9.]+) \\|`, "g"))].at(-1)?.[1]
        if (latest !== version) fail(surface.label, mirror.file, `规则表最新行 ${latest ?? "无"} ≠ ${version}`)
      }
    }
  }
  // 技能表：版本列与 frontmatter 一致
  const skills = surfaces.filter((surface) => surface.format === "skill")
  for (const file of SKILL_TABLE_FILES) {
    const text = readAt(finalRev, file)
    if (text === null) continue
    const rows = tableVersions(text)
    for (const surface of skills) {
      const name = surface.source.split("/")[1]
      const expected = versionText(readSurfaceVersion(surface, finalRev))
      const found = rows.get(name)
      if (!found) fail("技能表", file, `缺少 ${name} 行`)
      else if (expected && found !== expected) fail("技能表", file, `${name} 版本 ${found} ≠ ${expected}`)
    }
  }
  // 版本标记：标记值与对应常量一致
  const bySymbol = new Map(surfaces.map((surface) => [surface.symbol, surface]))
  for (const check of MARKER_CHECKS) {
    const surface = bySymbol.get(check.symbol)
    if (!surface) continue
    const expected = versionText(readSurfaceVersion(surface, finalRev))
    if (!expected) continue
    for (const dir of check.dirs) {
      if (!existsSync(join(root, dir))) continue
      const walk = (rel) => {
        for (const entry of readdirSync(join(root, rel), { withFileTypes: true })) {
          const next = `${rel}/${entry.name}`
          if (entry.isDirectory()) walk(next)
          else if (entry.name.endsWith(".md") || entry.name.endsWith(".css")) {
            const text = readFileSync(join(root, next), "utf8")
            for (const matched of text.matchAll(new RegExp(`<!-- ${check.marker}: v([0-9.]+) -->`, "g"))) {
              if (matched[1] !== expected) fail(check.label, next, `标记 v${matched[1]} ≠ ${expected}`)
            }
          }
        }
      }
      walk(dir)
    }
  }
}

// 规则时间锚点
function checkRulesAnchors(finalRev) {
  const rulesetText = readAt(finalRev, RULES_ANCHOR.ruleset)
  if (rulesetText === null) return
  if (!existsSync(join(root, RULES_ANCHOR.modules))) return
  let ruleset
  try {
    ruleset = JSON.parse(rulesetText)
  } catch {
    fail(RULES_ANCHOR.label, RULES_ANCHOR.ruleset, "JSON 解析失败")
    return
  }
  const modules = new Map()
  for (const entry of readdirSync(join(root, RULES_ANCHOR.modules))) {
    if (!entry.endsWith(".md")) continue
    const text = readAt(finalRev, `${RULES_ANCHOR.modules}/${entry}`)
    const matched = /^> 规则更新时间 (\d{4}-\d{2}-\d{2} \d{2}:\d{2})$/.exec((text ?? "").split("\n")[0] ?? "")
    if (!matched) fail(RULES_ANCHOR.label, `${RULES_ANCHOR.modules}/${entry}`, "首行不是合法更新时间")
    else modules.set(entry, matched[1])
  }
  for (const page of ruleset.pages ?? []) {
    const file = `${RULES_ANCHOR.pages}/${page.page}.md`
    const text = readAt(finalRev, file)
    if (text === null) continue
    const fenced = /^````markdown\n([\s\S]*?)^````/m.exec(text)?.[1] ?? ""
    const anchor = /^> 规则更新时间 (\d{4}-\d{2}-\d{2} \d{2}:\d{2})$/.exec(fenced.split("\n")[0] ?? "")?.[1]
    if (!anchor) {
      fail(RULES_ANCHOR.label, file, "规则全文首行不是合法更新时间")
      continue
    }
    const values = (page.modules ?? [])
      .map((id) => {
        const module = (ruleset.modules ?? []).find((item) => item.id === id)
        return module ? modules.get(module.file) : undefined
      })
      .filter(Boolean)
      .sort()
    const expected = values.at(-1)
    if (expected && anchor !== expected) fail(RULES_ANCHOR.label, file, `锚点 ${anchor} ≠ 所含模块最大值 ${expected}`)
  }
}

// 单个区间检查：逐提交检查增量
function checkCommits(surfaces, base, head) {
  const commits = (git("rev-list", "--reverse", `${base}..${head}`) ?? "").split("\n").filter(Boolean)
  const changedCount = new Map()
  for (const surface of surfaces) {
    if (surface.kind === "timestamp") continue
    for (const commit of commits) {
      const parent = git("rev-parse", `${commit}^`)?.trim()
      if (!parent) continue
      const before = readSurfaceVersion(surface, parent)
      const after = readSurfaceVersion(surface, commit)
      const from = versionText(before)
      const to = versionText(after)
      if (!from || !to) continue
      const changed = contentChanged(surface, parent, commit)
      const where = commitLabel(commit)
      if (surface.kind === "per-change") {
        if (changed && sameVersion(from, to)) fail(surface.label, where, `内容有改动但版本未递增：${from}`)
        if (!changed && !sameVersion(from, to)) fail(surface.label, where, `内容未变却递增：${from} → ${to}`)
        if (!sameVersion(from, to) && !legalStep(from, to, surface.width)) fail(surface.label, where, `跨级递增：${from} → ${to}`)
      } else {
        if (!sameVersion(from, to)) changedCount.set(surface.id, (changedCount.get(surface.id) ?? 0) + 1)
        if (!sameVersion(from, to) && !legalStep(from, to, surface.width)) fail(surface.label, where, `跨级递增：${from} → ${to}`)
        if (sameVersion(from, to) && warnContentChanged(surface, parent, commit)) {
          warn(surface.label, where, `兼容性产物有改动但版本未递增：${from}（需人工确认是否升版）`)
        }
      }
    }
  }
  return { commits, changedCount }
}

// 工作区检查：HEAD / 基线到当前文件
function checkWorkingTree(surfaces, base) {
  const changedCount = new Map()
  for (const surface of surfaces) {
    if (surface.kind === "timestamp") continue
    const before = readSurfaceVersion(surface, base)
    const after = readSurfaceVersion(surface, null)
    const from = versionText(before)
    const to = versionText(after)
    if (!from || !to) continue
    const changed = contentChanged(surface, base, null)
    if (surface.kind === "per-change") {
      if (changed && sameVersion(from, to)) fail(surface.label, "工作区", `内容有改动但版本未递增：${from}`)
      if (!changed && !sameVersion(from, to)) fail(surface.label, "工作区", `内容未变却递增：${from} → ${to}`)
      if (!sameVersion(from, to) && !legalStep(from, to, surface.width)) fail(surface.label, "工作区", `跨级递增：${from} → ${to}`)
    } else {
      if (!sameVersion(from, to)) changedCount.set(surface.id, (changedCount.get(surface.id) ?? 0) + 1)
      if (!sameVersion(from, to) && !legalStep(from, to, surface.width)) fail(surface.label, "工作区", `跨级递增：${from} → ${to}`)
      if (sameVersion(from, to) && warnContentChanged(surface, base, null)) {
        warn(surface.label, "工作区", `兼容性产物有改动但版本未递增：${from}（需人工确认是否升版）`)
      }
    }
  }
  return changedCount
}

// 批次上限：同一未发布批次同一面最多一次增量
function checkBatchTotals(surfaces, base, changedCount, finalRev) {
  for (const surface of surfaces) {
    if (surface.kind !== "batch" && surface.kind !== "release") continue
    const count = changedCount.get(surface.id) ?? 0
    if (surface.kind === "batch" && count > 1) {
      const from = versionText(readSurfaceVersion(surface, base))
      const to = versionText(readSurfaceVersion(surface, finalRev))
      fail(surface.label, "批次", `同一未发布批次内递增 ${count} 次：${from} → ${to}`)
    }
    const from = versionText(readSurfaceVersion(surface, base))
    const to = versionText(readSurfaceVersion(surface, finalRev))
    if (from && to && !sameVersion(from, to) && !legalStep(from, to, surface.width)) {
      fail(surface.label, "批次", `批次内跨级：${from} → ${to}`)
    }
  }
}

// 时间锚点逐提交联动：内容变则锚点变，锚点变则内容变
function checkAnchorCommits(base, head) {
  const modulesDir = join(root, RULES_ANCHOR.modules)
  if (!existsSync(modulesDir)) return
  const commits = (git("rev-list", "--reverse", `${base}..${head}`) ?? "").split("\n").filter(Boolean)
  for (const entry of readdirSync(modulesDir)) {
    if (!entry.endsWith(".md")) continue
    const file = `${RULES_ANCHOR.modules}/${entry}`
    for (const commit of commits) {
      const parent = git("rev-parse", `${commit}^`)?.trim()
      if (!parent) continue
      const before = readAt(parent, file)
      const after = readAt(commit, file)
      if (before === null || after === null) continue
      const beforeAnchor = before.split("\n")[0]
      const afterAnchor = after.split("\n")[0]
      const beforeBody = before.split("\n").slice(1).join("\n")
      const afterBody = after.split("\n").slice(1).join("\n")
      const where = commitLabel(commit)
      if (beforeBody !== afterBody && beforeAnchor === afterAnchor) {
        fail(RULES_ANCHOR.label, where, `${file} 内容有改动但锚点未更新`)
      }
      if (beforeBody === afterBody && beforeAnchor !== afterAnchor) {
        fail(RULES_ANCHOR.label, where, `${file} 内容未变却刷新锚点`)
      }
    }
  }
}

// 时间锚点工作区联动：工作区正文变则锚点须变，正文未变则锚点不得刷新
function checkAnchorWorkingTree(base) {
  const modulesDir = join(root, RULES_ANCHOR.modules)
  if (!existsSync(modulesDir)) return
  for (const entry of readdirSync(modulesDir)) {
    if (!entry.endsWith(".md")) continue
    const file = `${RULES_ANCHOR.modules}/${entry}`
    const before = readAt(base, file)
    const after = readAt(null, file)
    if (before === null || after === null) continue
    const beforeAnchor = before.split("\n")[0]
    const afterAnchor = after.split("\n")[0]
    const beforeBody = before.split("\n").slice(1).join("\n")
    const afterBody = after.split("\n").slice(1).join("\n")
    if (beforeBody !== afterBody && beforeAnchor === afterAnchor) fail(RULES_ANCHOR.label, "工作区", `${file} 内容有改动但锚点未更新`)
    if (beforeBody === afterBody && beforeAnchor !== afterAnchor) fail(RULES_ANCHOR.label, "工作区", `${file} 内容未变却刷新锚点`)
  }
}

// 运行
if (!isGitRepo()) {
  console.error("版本增量检查需要 git 仓库")
  process.exit(1)
}

const allSurfaces = buildVersionSurfaces(root)
const rangeArg = valueOf("--range")
const baseArg = valueOf("--base")
const envBase = (process.env.VERIFY_DIFF_BASE ?? "").trim()
const mode = rangeArg ? "range" : has("--last-tag") ? "last-tag" : "base"
const base = mode === "range" ? rangeArg.split("..")[0] : mode === "last-tag" ? git("describe", "--tags", "--abbrev=0")?.trim() : baseArg || envBase || "HEAD"

if (!base) {
  console.error("版本增量检查未找到基线：请传 --base / --range，或确保存在发布标签")
  process.exit(1)
}
if (git("rev-parse", "--verify", "--quiet", base) === null) {
  console.error(`版本增量检查基线不存在：${base}`)
  process.exit(1)
}

// 只检查本仓库真实存在的版本面：外部仓 / 假现场不因缺文件反复跑 git
const surfaces = allSurfaces.filter((surface) => {
  if (surface.kind === "timestamp") return true
  if (existsSync(join(root, surface.source))) return true
  return readAt(base, surface.source) !== null
})

let changedCount = new Map()
if (mode === "range") {
  const result = checkCommits(surfaces, base, "HEAD")
  changedCount = result.changedCount
  checkAnchorCommits(base, "HEAD")
  checkBatchTotals(surfaces, base, changedCount, "HEAD")
  checkMirrors(surfaces, "HEAD")
  checkRulesAnchors("HEAD")
} else {
  const result = checkCommits(surfaces, base, "HEAD")
  changedCount = result.changedCount
  checkAnchorCommits(base, "HEAD")
  checkAnchorWorkingTree(base)
  const workingCount = checkWorkingTree(surfaces, "HEAD")
  for (const [id, count] of workingCount) changedCount.set(id, (changedCount.get(id) ?? 0) + count)
  checkBatchTotals(surfaces, base, changedCount, null)
  checkMirrors(surfaces, null)
  checkRulesAnchors(null)
}

if (warnings.length > 0) {
  console.log(`版本增量检查：${warnings.length} 项提示`)
  for (const item of warnings) console.log(`【warn】${item}`)
}
if (errors.length > 0) {
  console.error(`版本增量检查：${errors.length} 项错误`)
  for (const item of errors) console.error(`【error】${item}`)
  process.exit(1)
}
console.log(`版本增量检查：${surfaces.length - 1} 个版本面通过（基线 ${base}）`)
