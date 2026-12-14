// 仓库自检：技能版本四点一致、技能表用途列不残留旧术语、SKILL 引用的 references 存在、active 任务登记的触达路径真实存在
// 只服务本仓库（不属产品能力）：用 node 直跑，由 scripts/verify.mjs 统一挂载
// 另提供 --diff [base]：归档前比对「登记了触达却没改 / 改了触达面却没登记」，仅告警不阻断
import { spawnSync } from "node:child_process"
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { TOUCH_FILES, TOUCH_PREFIXES } from "./touch-surface.mjs"

const root = process.cwd()
const errors = []
const warns = []

// --diff [base]：默认基线 HEAD；不传该参数则跳过比对（verify 在归档后执行，此时 active 已空，跑了也是空转）
const diffIndex = process.argv.indexOf("--diff")
const diffNext = process.argv[diffIndex + 1]
const diffBase = diffIndex < 0 ? null : diffNext && !diffNext.startsWith("-") ? diffNext : "HEAD"

// 读文本并归一换行：Windows 检出会把文本转为 CRLF，逐字节比对会误判
function read(rel) {
  return readFileSync(join(root, rel), "utf8")
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
}

// 技能目录名集合（含 SKILL.md 的目录）
const skillsDir = join(root, "skills")
const skillNames = readdirSync(skillsDir)
  .filter((name) => existsSync(join(skillsDir, name, "SKILL.md")))
  .sort()

// 小工具：取 frontmatter 缩进键
function frontmatterValue(text, key) {
  const frontmatter = /^---\n([\s\S]*?)\n---/.exec(text)
  if (!frontmatter) return ""
  const matched = new RegExp(`^[ \\t]+${key}:[ \\t]*"?([^"\\n]+?)"?[ \\t]*$`, "m").exec(frontmatter[1])
  return matched?.[1]?.trim() ?? ""
}

// 技能真源：版本双写位与层级
const skillMeta = new Map()
for (const name of skillNames) {
  const text = read(`skills/${name}/SKILL.md`)
  const version = frontmatterValue(text, "version")
  const body = /^> 本技能版本 ([^\s（(]+)/m.exec(text)?.[1] ?? ""
  const tier = frontmatterValue(text, "tier")
  skillMeta.set(name, { version, tier, text })
  if (version !== body) {
    errors.push(`skills/${name}/SKILL.md 版本双写位不一致：frontmatter ${version || "无"} / 正文 ${body || "无"}`)
  }
  if (!version) errors.push(`skills/${name}/SKILL.md 未声明 metadata.version`)
  // 版本行须给出会话预检路径：内置技能指向 skill status --session，跨包技能可写版本检查结果
  const versionLine = /^> 本技能版本[^\n]*/m.exec(text)?.[0] ?? ""
  if (versionLine && !/skill status --session|版本检查结果/.test(versionLine)) {
    errors.push(`skills/${name}/SKILL.md 版本行未给出会话预检路径：补「与 skill status --session 的仓库版本不一致时重读」或等价的本地检查方式`)
  }
  // 版本行不得写仓库相对路径：技能随包分发，用户侧只有技能源目录
  if (versionLine && /skills\/[^\s`]*SKILL\.md/.test(versionLine)) {
    errors.push(`skills/${name}/SKILL.md 版本行含仓库相对路径：改为「重读技能正文（技能源见 toolkit skill status）」`)
  }
  // 技能入口随包分发：不得出现本仓规范编号或仓库脚本路径，读者项目没有这些对象
  for (const [label, pattern] of [
    ["本仓规范编号 C-<n>", /\bC-\d+\b/],
    ["仓库脚本路径 scripts/*.mjs", /scripts\/[a-z0-9-]+\.mjs/],
  ]) {
    if (pattern.test(text)) errors.push(`skills/${name}/SKILL.md 出现${label}：改为通用表述或放进 references`)
  }
}
checkSkillBump()

// 技能内容改动但版本未递增：三段式内容版本按每次变更递增，比较对象是 HEAD
function checkSkillBump() {
  const changed = spawnSync("git", ["status", "--porcelain", "--", "skills"], { cwd: root, encoding: "utf8" })
  if (changed.status !== 0) return
  const paths = (changed.stdout ?? "")
    .split(/\r?\n/)
    .map((line) => line.slice(3).trim().replace(/^.* -> /, ""))
    .filter((path) => /^skills\/[^/]+\/(SKILL\.md|references\/.+\.md|assets\/.+)$/.test(path))
  for (const name of new Set(paths.map((path) => path.split("/")[1]))) {
    const current = skillMeta.get(name)?.version
    if (!current) continue
    const head = spawnSync("git", ["show", `HEAD:skills/${name}/SKILL.md`], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
    // 新技能没有 HEAD 版本可比，首次落地不要求再次递增
    if (head.status !== 0) continue
    const headVersion = frontmatterValue((head.stdout ?? "").replace(/\r\n/g, "\n"), "version")
    if (headVersion && headVersion === current) {
      errors.push(`skills/${name} 内容有改动但版本未递增：运行 toolkit skill bump ${name} patch`)
    }
  }
}

// 技能体量：入口超过上限说明细节未下沉；阈值只在此处维护，task verify 与 CI 共用同一判据
const SKILL_BUDGET = 8000
for (const name of skillNames) {
  const chars = read(`skills/${name}/SKILL.md`).length
  if (chars > SKILL_BUDGET) {
    errors.push(`skills/${name}/SKILL.md 达 ${chars} 字符，超过 ${SKILL_BUDGET}：把细节下沉 references/`)
  }
}

// 解析技能表：表头以「技能」开头，跳过隔离行，读到非表格行为止
function skillTableRows(file) {
  const lines = read(file).split("\n")
  const rows = []
  let state = "seek"
  for (const line of lines) {
    if (state === "seek") {
      if (/^\|\s*技能\s*\|/.test(line)) state = "split"
      continue
    }
    if (state === "split") {
      state = "rows"
      continue
    }
    if (!line.startsWith("|")) break
    rows.push(line.split("|").slice(1, -1).map((cell) => cell.trim()))
  }
  return rows
}

// 两张技能表：名称集合、版本、层级、用途列行内代码必须与真源一致
const tableFiles = ["skills/README.md", "docs/guide/skills.md"]
for (const file of tableFiles) {
  const rows = skillTableRows(file)
  if (rows.length === 0) {
    errors.push(`${file} 未找到技能表`)
    continue
  }
  const listed = new Set()
  for (const cells of rows) {
    const cellName = cells[0] ?? ""
    const name = /(fxri-[a-z0-9-]+)/.exec(cellName)?.[1] ?? ""
    if (!name) continue
    listed.add(name)
    const meta = skillMeta.get(name)
    if (!meta) {
      errors.push(`${file} 列出的 ${name} 在 skills/ 下不存在`)
      continue
    }
    const version = cells[1] ?? ""
    if (version !== meta.version) errors.push(`${file} 的 ${name} 版本 ${version} ≠ frontmatter ${meta.version}`)
    const tier = cells[3] ?? ""
    if (tier && meta.tier && tier !== meta.tier) errors.push(`${file} 的 ${name} 层级 ${tier} ≠ frontmatter ${meta.tier}`)
    // 用途列的行内代码片段必须仍存在于对应 SKILL：旧标签、已删参数名就藏在这里
    const usage = cells[2] ?? ""
    for (const match of usage.matchAll(/`([^`]+)`/g)) {
      const snippet = match[1]
      if (!meta.text.includes(snippet)) errors.push(`${file} 的 ${name} 用途列引用 \`${snippet}\`，该片段在 SKILL.md 中不存在`)
    }
  }
  for (const name of skillNames) {
    if (!listed.has(name)) errors.push(`${file} 缺少技能 ${name} 的行`)
  }
}

// 技能内 references 引用：SKILL.md 与 references 里指向 `references/xxx.md` 的写法必须可解析，
// 防止拆档、改名后引用悬空；用户项目文件名（index.md / common.md 等）与兄弟技能的裸文件名不在检查面内
function skillMarkdowns(dir) {
  const files = []
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`
    if (entry.isDirectory()) files.push(...skillMarkdowns(rel))
    else if (entry.name.endsWith(".md")) files.push(rel)
  }
  return files
}

// 提取 .md 引用：内联代码与相对链接两种写法
function markdownRefs(text) {
  const refs = new Set()
  for (const matched of text.matchAll(/`([^`\n]+?\.md)`/g)) refs.add(matched[1])
  for (const matched of text.matchAll(/\]\(([^)\s]+?\.md)(?:#[^)]*)?\)/g)) refs.add(matched[1])
  return refs
}

for (const name of skillNames) {
  const skillRoot = `skills/${name}`
  for (const file of skillMarkdowns(skillRoot)) {
    const fileDir = file.slice(0, file.lastIndexOf("/"))
    for (const ref of markdownRefs(read(file))) {
      const base = ref.split("#")[0]
      // 只看 references 目录：外链、占位符、用户项目文件与兄弟技能裸名均不参与解析
      if (!/(^|\/)references\//.test(base) || /^[a-z]+:\/\//i.test(base) || base.includes("<")) continue
      // 依次按「引用所在文件目录」「skills/ 根（兄弟技能路径）」「技能根」解析
      const candidates = [join(fileDir, base), join("skills", base), join(skillRoot, base)]
      // 兄弟技能引用解析不到时不在此处报错：允许改读包内真源，兜底要求由 C-49 检查
      if (!candidates.some((candidate) => existsSync(join(root, candidate))) && !base.includes("../fxri-")) {
        errors.push(`${file} 引用的 ${ref} 不存在`)
      }
    }
  }
}

// C-49 离线自包含：技能正文不得依赖远端页面，越界相对链接与无兜底的兄弟技能引用均阻断
// 只扫 SKILL.md / references / assets 的正文；skills/README.md 属包内说明，不纳入远端链接禁令
const PACKAGE_FILES = (() => {
  if (!existsSync(join(root, "package.json"))) return ["skills"]
  try {
    const pkg = JSON.parse(read("package.json"))
    return Array.isArray(pkg.files) ? pkg.files : ["skills"]
  } catch {
    return ["skills"]
  }
})()

// 去围栏代码块与行内代码：示例写法不是真实链接，避免文档里的示例被误判
function stripCode(text) {
  return text.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "")
}

// 统一正斜杠：Windows 下 join 产出反斜杠，与白名单前缀比对前先归一
function toPosix(rel) {
  return rel.replace(/\\/g, "/")
}

// 包内分发白名单：路径首段命中 package.json files 即视为随包
function inPackageFiles(rel) {
  const normalized = toPosix(rel).replace(/^\.\//, "")
  if (normalized.startsWith("skills/")) return true
  return PACKAGE_FILES.some((entry) => normalized === entry || normalized.startsWith(`${entry}/`))
}

// 兄弟技能引用的兜底句：指出改读位置即可（技能源目录 / 包内真源 / 兄弟路径不存在）
const SIBLING_FALLBACK = /技能源|包内真源|兄弟路径不存在|兄弟技能/

for (const name of skillNames) {
  const skillRoot = `skills/${name}`
  for (const file of skillMarkdowns(skillRoot)) {
    // 只扫随包技能正文：SKILL.md、references / assets 下的 markdown
    if (!/(^|\/)(SKILL\.md|references\/.+\.md|assets\/.+\.md)$/.test(file)) continue
    const text = read(file)
    // 版本行自带「技能源」声明，不能拿来替代正文引用的兜底句：判兜底前先剔除
    const textWithoutVersion = text.replace(/^> 本技能版本[^\n]*$/m, "")
    const body = stripCode(text)
    // 远端链接：frontmatter source 与明确标注可选的链接行除外
    body.split("\n").forEach((line, index) => {
      if (/^\s*source\s*:/.test(line)) return
      if (/可选|在线|网络可用时/.test(line)) return
      const matched = /https?:\/\/\S+/.exec(line)
      if (matched) errors.push(`${file} L${index + 1} 出现未标注可选的远端链接：${matched[0]}（C-49 离线自包含）`)
    })
    // 相对链接：本技能目录内存在即可；技能外须在 package.json files 白名单内
    const fileDir = file.slice(0, file.lastIndexOf("/"))
    for (const matched of body.matchAll(/\]\(([^)\s#]+)(?:#[^)]*)?\)/g)) {
      const target = matched[1]
      if (/^[a-z]+:/i.test(target) || target.startsWith("#") || target.includes("<")) continue
      const resolved = toPosix(join(fileDir, target))
      if (existsSync(join(root, resolved))) {
        if (!resolved.startsWith(`${skillRoot}/`) && !inPackageFiles(resolved)) {
          errors.push(`${file} 链接指向未随包分发的 ${target}（C-49 离线自包含）`)
        }
        continue
      }
      if (/\.\.\/fxri-[^/]+\//.test(target) && !SIBLING_FALLBACK.test(textWithoutVersion)) {
        errors.push(`${file} 的兄弟技能引用 ${target} 缺少「技能源 / 包内真源」兜底（C-49）`)
        continue
      }
      errors.push(`${file} 链接目标不存在：${target}`)
    }
    // 兄弟技能行内引用：允许，但整篇须有兜底句；带 ../ 与裸 fxri-*/references 两种写法都算
    const siblingInline = [...text.matchAll(/`((?:\.\.\/)*fxri-[a-z][a-z0-9-]*\/[^`]+\.md)`/g)].map((match) => match[1])
    if (siblingInline.length > 0 && !SIBLING_FALLBACK.test(textWithoutVersion)) {
      errors.push(`${file} 的兄弟技能引用 ${siblingInline[0]} 缺少「技能源 / 包内真源」兜底（C-49）`)
    }
  }
}

// 源码内部符号泄漏：随包技能正文只写用户可观察行为，不写源码仓里的内部标识
function collectRepoIdentifiers() {
  const ids = new Map()
  const walk = (dir, out = []) => {
    for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
      const next = `${dir}/${entry.name}`
      if (entry.isDirectory()) {
        if (entry.name === "__tests__" || entry.name === "node_modules") continue
        walk(next, out)
      } else if (/\.(ts|mts|cts|js|mjs|cjs)$/.test(entry.name)) {
        out.push(next)
      }
    }
    return out
  }
  for (const top of ["src", "scripts"].filter((dir) => existsSync(join(root, dir)))) {
    for (const file of walk(top)) {
      const text = read(file)
      for (const matched of text.matchAll(/(?:^|\n)\s*(?:export\s+)?(?:async\s+)?(?:function|const|let|class|type|interface|enum)\s+([A-Za-z_][A-Za-z0-9_]*)/g)) {
        if (!ids.has(matched[1])) ids.set(matched[1], file)
      }
    }
  }
  return ids
}

// 公开契约面：文档、模板、schema 与概念目录已公开展示的标识不算泄漏
function collectPublicText() {
  const parts = []
  const walkText = (dir, out = []) => {
    for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
      const next = `${dir}/${entry.name}`
      if (entry.isDirectory()) {
        if (entry.name === "node_modules" || entry.name === "dist") continue
        walkText(next, out)
      } else if (/\.(md|json|ts|tsx|vue|css|mjs|js)$/.test(entry.name)) {
        out.push(next)
      }
    }
    return out
  }
  for (const top of ["docs", "templates", "schemas", "concepts"].filter((dir) => existsSync(join(root, dir)))) {
    for (const file of walkText(top)) parts.push(read(file))
  }
  for (const file of ["README.md", "SPEC.md"].filter((path) => existsSync(join(root, path)))) parts.push(read(file))
  return parts.join("\n")
}

const repoIdentifiers = collectRepoIdentifiers()
const publicText = collectPublicText()
for (const name of skillNames) {
  for (const file of skillMarkdowns(`skills/${name}`)) {
    if (!file.endsWith(".md")) continue
    const text = read(file)
    for (const matched of text.matchAll(/`([^`\n]+)`/g)) {
      const token = (matched[1] ?? "").trim()
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(token)) continue
      if (!/^[A-Z][A-Z0-9_]{3,}$/.test(token) && !/^[a-z]+[A-Z][A-Za-z0-9]*$/.test(token)) continue
      if (!repoIdentifiers.has(token) || publicText.includes(token)) continue
      const line = text.slice(0, matched.index).split("\n").length
      errors.push(`${file} L${line} 写了源码内部符号「${token}」：改为用户可观察的行为表述，不引用本仓源码标识`)
    }
  }
}

// 通用技能规范中立性：writing-skill 面向所有技能包，正文不得出现某产品的命令、路径与包内文件名
// 去 frontmatter（name / source 属本包登记）与版本行（随包分发声明），其余正文按实现中立检查
function stripFrontmatter(text) {
  const normalized = text.replace(/\r\n/g, "\n")
  if (!normalized.startsWith("---\n")) return normalized
  const end = normalized.indexOf("\n---", 4)
  return end === -1 ? normalized : normalized.slice(end + 4)
}

const NEUTRAL_SKILL = "skills/fxri-writing-skill"
if (existsSync(join(root, NEUTRAL_SKILL))) {
  for (const file of skillMarkdowns(NEUTRAL_SKILL)) {
    if (!/(^|\/)(SKILL\.md|references\/.+\.md)$/.test(file)) continue
    const body = stripFrontmatter(read(file))
      .split("\n")
      .filter((line) => !line.startsWith("> 本技能版本"))
      .join("\n")
    const forbidden = [
      { pattern: /\btoolkit\b/i, label: "产品名 toolkit" },
      { pattern: /\.\.\/fxri-/i, label: "兄弟技能相对路径" },
      { pattern: /fxri-[a-z]/i, label: "具体技能名 / 族前缀" },
      { pattern: /namespaces\.json/i, label: "包内文件名 namespaces.json" },
    ]
    for (const item of forbidden) {
      const hit = item.pattern.exec(body)
      if (!hit) continue
      errors.push(`${file} 的通用技能规范出现${item.label}「${hit[0]}」：改写为实现中立表述`)
    }
  }
}

// AGENTS 是本仓项目规则：命令示例须用仓库产物直调（node dist/cli.js），写成全局 toolkit 可能验证到已安装旧包。
// 安装类语句（pnpm add -g / skill install）描述的是用户侧安装入口，不属执行示例，不在此检查面内
if (existsSync(join(root, "AGENTS.md"))) {
  // 可变流程细节只进 skills：AGENTS 出现成段流程枚举即提示收敛（C-6）
  const flowPatterns = [
    { pattern: /验收\s*→\s*归档\s*→\s*沉淀\s*→\s*提交/, label: "收尾流程枚举" },
    { pattern: /一次覆盖改动面全部检查/, label: "verify 覆盖细节" },
    { pattern: /未登记业务改动与任务档体检/, label: "verify 覆盖细节" },
    { pattern: /--allow-full|--full-intent|--full-reason-kind/, label: "verify 参数枚举" },
    { pattern: /metadata\.triggers|120–400 字/, label: "维护者清单细节" },
  ]
  read("AGENTS.md")
    .split("\n")
    .forEach((line, index) => {
      if (/pnpm add -g|skill install/.test(line)) return
      // 本仓自举说明：同行已给出 node dist/cli.js 替换口径时，裸 toolkit 指技能正文里的调用，不属误用
      if (/node dist\/cli\.js/.test(line)) return
      if (/`toolkit\s/.test(line)) {
        errors.push(`AGENTS.md L${index + 1} 的命令示例用了全局 toolkit：改 \`node dist/cli.js <域> …\``)
      }
      for (const item of flowPatterns) {
        if (item.pattern.test(line)) {
          errors.push(`AGENTS.md L${index + 1} 复述了${item.label}：流程细节留在 skills，AGENTS 只写指针`)
        }
      }
    })
}

// 站点导航锚点：site-nav.json 不在 docs-consistency 的 markdown 链接校验面内，锚点写错或标题改名会让深链静默失效
const NAV_FILE = "docs/site-nav.json"

// 归一口径：去空白、去标点与符号、转小写。只抓「锚点写错 / 标题被改名」，不复刻 VitePress 的 slugify 细节
function normalizeHeading(text) {
  return text.toLowerCase().replace(/[\s\p{P}\p{S}]/gu, "")
}

// 站内路径 → 页面文件：/ 映射 docs/index.md，/cli 兼容 docs/cli.md 与 docs/cli/index.md
function resolveDocPage(pathname) {
  const trimmed = pathname.replace(/\/+$/, "")
  const candidates = trimmed === "" ? ["docs/index.md"] : [`docs${trimmed}.md`, `docs${trimmed}/index.md`]
  return candidates.find((candidate) => existsSync(join(root, candidate)))
}

// 取文件里的真实标题：跳过 fenced code block，避免把代码注释里的 # 当成标题
function headingTexts(file) {
  const headings = []
  let fenced = false
  for (const line of read(file).split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced
      continue
    }
    if (fenced) continue
    const matched = /^#{1,6}\s+(.+?)\s*#*$/.exec(line)
    if (matched) headings.push(matched[1])
  }
  return headings
}

if (existsSync(join(root, NAV_FILE))) {
  const nav = JSON.parse(read(NAV_FILE))
  const links = []
  // 通用遍历：nav / sidebar / locales.<语言> 三种形状都含 link 与 items 嵌套，逐层收集即可覆盖
  const collectLinks = (node) => {
    if (Array.isArray(node)) {
      node.forEach(collectLinks)
      return
    }
    if (!node || typeof node !== "object") return
    if (typeof node.link === "string") links.push(node.link)
    Object.values(node).forEach(collectLinks)
  }
  collectLinks(nav)
  for (const link of links) {
    const [pathname, anchor] = link.split("#")
    if (!anchor || !pathname.startsWith("/")) continue
    const page = resolveDocPage(pathname)
    if (!page) {
      errors.push(`${NAV_FILE} 的 ${link} 指向不存在的页面 ${pathname}`)
      continue
    }
    const headings = headingTexts(page)
    const target = normalizeHeading(anchor)
    // 判据取等值：包含关系会把近似标题当命中（如锚点「安装」放过「安装与环境」）
    const matched = headings.some((heading) => normalizeHeading(heading) === target)
    if (!matched) {
      errors.push(`${NAV_FILE} 的 ${link} 在 ${page} 中找不到对应标题（可用：${headings.slice(0, 12).join(" / ")}）`)
    }
  }
}

// active 任务「影响范围」里登记的触达路径（`- 文档触达：a、b`，可选）
function activeTaskFiles(dir) {
  if (!existsSync(dir)) return []
  const files = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) files.push(...activeTaskFiles(full))
    else if (entry.name.endsWith(".md")) files.push(full)
  }
  return files
}

// 读取单个任务文件里的触达登记
function readTouches(file) {
  const paths = []
  for (const line of readFileSync(file, "utf8").replace(/\r\n/g, "\n").split("\n")) {
    const matched = /^\s*-\s*文档触达：(.+)$/.exec(line)
    if (!matched) continue
    for (const item of matched[1].split(/[、,，]/)) {
      const rel = item.trim()
      if (rel) paths.push(rel)
    }
  }
  return paths
}

// 登记路径 → 登记它的任务文件（多人共用任务档时同一路径可能出现多次，只用于告警定位）
const touchesByPath = new Map()
for (const file of activeTaskFiles(join(root, ".tasks", "active"))) {
  const label = relative(root, file).split("\\").join("/")
  for (const rel of readTouches(file)) {
    if (!existsSync(join(root, rel))) {
      errors.push(`${label} 的文档触达指向不存在的路径：${rel}`)
      continue
    }
    const owners = touchesByPath.get(rel) ?? []
    owners.push(label)
    touchesByPath.set(rel, owners)
  }
}

// 改动比对：登记了触达却未改动 / 改动了触达面却没登记，均只告警
function changedPaths(base) {
  if (spawnSync("git", ["rev-parse", "--verify", "--quiet", base], { cwd: root, encoding: "utf8" }).status !== 0) return null
  const diff = spawnSync("git", ["diff", "--name-only", base], { cwd: root, encoding: "utf8" })
  const untracked = spawnSync("git", ["ls-files", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" })
  if (diff.status !== 0 || untracked.status !== 0) return null
  const paths = new Set()
  for (const raw of `${diff.stdout}\n${untracked.stdout}`.split("\n")) {
    const rel = raw.trim().split("\\").join("/")
    if (rel) paths.add(rel)
  }
  return paths
}

let diffRan = false
if (diffBase) {
  const changed = changedPaths(diffBase)
  if (changed === null) {
    console.log(`改动比对：跳过（基线 ${diffBase} 不存在或当前目录不是 git 仓库）`)
  } else {
    diffRan = true
    for (const [rel, owners] of touchesByPath) {
      if (!changed.has(rel)) warns.push(`登记了触达但本次未改动：${rel}（登记于 ${owners.join("、")}）`)
    }
    for (const rel of changed) {
      if (touchesByPath.has(rel)) continue
      if (TOUCH_FILES.includes(rel) || TOUCH_PREFIXES.some((prefix) => rel.startsWith(prefix))) {
        warns.push(`改动了触达面但未登记：${rel}（在对应任务的「影响范围」补一行 - 文档触达：…）`)
      }
    }
  }
}

// 规则块内只放业务文本：解释性说明（模块归属、升级入口、读者定位）留在规则页围栏外，页面可见但不进上下文
// 扫描模块正文与规则页围栏块，均跳过首行的更新时间锚点——锚点随快照复制走，属业务参照物
// 「本文」需排除「文本文件 / 文档」等正常业务词，故用前瞻断言而非纯子串
const READER_PATTERNS = [
  { label: "本模块", re: /本模块/ },
  { label: "本页", re: /本页/ },
  { label: "本文", re: /本文(?![件档章])/ },
  { label: "文档站", re: /文档站/ },
  { label: "重新复制", re: /重新复制/ },
  { label: "目标读者", re: /目标读者/ },
  { label: "按需增删", re: /按需增删/ },
]
const ruleTexts = []
const rulesDir = join(root, "templates", "rules")
if (existsSync(rulesDir)) {
  for (const name of readdirSync(rulesDir)) {
    if (name.endsWith(".md")) ruleTexts.push({ rel: `templates/rules/${name}`, text: read(`templates/rules/${name}`) })
  }
}
const docsRulesDir = join(root, "docs", "rules")
if (existsSync(docsRulesDir)) {
  for (const name of readdirSync(docsRulesDir)) {
    if (!name.endsWith(".md")) continue
    const rel = `docs/rules/${name}`
    const fenced = /^````markdown\n([\s\S]*?)^````/m.exec(read(rel))
    if (fenced) ruleTexts.push({ rel, text: fenced[1] })
  }
}
for (const { rel, text } of ruleTexts) {
  const body = text.split("\n").slice(1).join("\n")
  for (const { label, re } of READER_PATTERNS) {
    if (re.test(body)) errors.push(`${rel} 的可复制正文出现读者向措辞「${label}」：移到规则页围栏外并保持页面可见`)
  }
}

// 命令域：从命令注册表派生「有子命令的顶层命令」；别名与弃用路径不要求独立文档入口
// 假现场（最小仓库）没有注册表时返回 null，由调用方跳过该项
function registryDomains() {
  const registry = "src/command-registry.ts"
  if (!existsSync(join(root, registry))) return null
  const text = read(registry)
  const entries = [...text.matchAll(/\{\s*path:\s*"([^"]+)"([^}]*)\}/g)].map((matched) => ({ path: matched[1], body: matched[2] }))
  const declared = [...text.matchAll(/path:\s*"/g)].length
  if (entries.length !== declared) {
    errors.push(`src/command-registry.ts 解析到 ${entries.length} 条命令，但源码出现 ${declared} 处 path:，结构可能已变化`)
  }
  const topLevel = entries.filter((entry) => !entry.path.includes(" ") && !entry.body.includes("deprecatesTo"))
  return [
    ...new Set(
      topLevel
        .filter((top) => entries.some((entry) => entry.path.startsWith(`${top.path} `)))
        .map((top) => top.path),
    ),
  ]
}

// CLI 入口矩阵、术语表与退出码总览：docs/cli.md 是新增命令的默认口径，缺块即视为文档与实现开始漂移
// 假现场（只含技能表的最小仓库）没有 docs/cli.md：跳过，不把缺失当违规
if (existsSync(join(root, "docs", "cli.md"))) {
  const cliDoc = read("docs/cli.md")
  const entrySection = /## 裸命令入口\n([\s\S]*?)\n## /.exec(cliDoc)?.[1] ?? ""
  if (!entrySection) errors.push("docs/cli.md 缺少「裸命令入口」小节：入口行为须与实现逐域核对")
  const domains = registryDomains()
  if (domains !== null) {
    if (domains.length === 0) errors.push("未能从命令注册表派生命令域：裸命令入口核对无对象")
    for (const domain of domains) {
      if (entrySection && !entrySection.includes(`\`toolkit ${domain}\``)) {
        errors.push(`docs/cli.md 的裸命令入口缺少 \`toolkit ${domain}\``)
      }
    }
  }
  // 术语真源已迁到 docs/glossary.md：CLI 页只留指向，术语行须在词汇表页可查
  const glossaryPath = join(root, "docs", "glossary.md")
  const glossaryDoc = existsSync(glossaryPath) ? read("docs/glossary.md") : ""
  const termsSection = /## CLI 参数与机器键\n([\s\S]*?)\n## /.exec(glossaryDoc)?.[1] ?? ""
  if (existsSync(glossaryPath) && !termsSection) {
    errors.push("docs/glossary.md 缺少「CLI 参数与机器键」小节：层 / 面 / 名单 / 预演等术语须有单一出处")
  }
  for (const term of ["层", "面", "名单", "预演", "确认", "来源", "目标", "范围"]) {
    if (termsSection && !termsSection.includes(`| ${term} |`)) errors.push(`docs/glossary.md 术语表缺少「${term}」`)
  }
  if (existsSync(glossaryPath) && !cliDoc.includes("./glossary#cli-参数与机器键")) {
    errors.push("docs/cli.md 未指向术语真源（./glossary#cli-参数与机器键）")
  }
  // 退出码数值表以 docs/cli/exit-codes.md 为单一真源：cli.md 只引用，不重复维护表格
  if (!cliDoc.includes("./cli/exit-codes")) errors.push("docs/cli.md 未引用退出码单一真源（./cli/exit-codes）")
  const exitDocPath = join(root, "docs", "cli", "exit-codes.md")
  if (existsSync(exitDocPath)) {
    const exitDoc = read("docs/cli/exit-codes.md")
    if (!exitDoc.includes("<!-- toolkit:exit-codes:start -->") || !exitDoc.includes("<!-- toolkit:exit-codes:end -->")) {
      errors.push("docs/cli/exit-codes.md 缺少生成标记：数值表须由 src/exit-codes.ts 生成")
    }
  } else {
    errors.push("缺少 docs/cli/exit-codes.md：退出码必须有单一真源页")
  }
}

// 首个一级标题：跳过 frontmatter 与 fenced 代码块，剥掉行内 HTML 锚点
function firstH1(file) {
  const lines = read(file).split("\n")
  // frontmatter 里允许以 # 开头的注释行（如首页说明），不参与标题识别
  let start = 0
  if (lines[0] === "---") {
    const end = lines.indexOf("---", 1)
    if (end > 0) start = end + 1
  }
  let fenced = false
  for (const line of lines.slice(start)) {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced
      continue
    }
    if (fenced) continue
    const matched = /^#\s+(.+?)\s*#*$/.exec(line)
    if (matched) return matched[1].replace(/<[^>]+>/g, "").trim()
  }
  return ""
}

// 页面顶层 frontmatter 文本值：与技能 metadata 的缩进键不同，页面用顶层键
function pageFrontmatterValue(text, key) {
  const frontmatter = /^---\n([\s\S]*?)\n---/.exec(text)
  if (!frontmatter) return ""
  const matched = new RegExp(`^${key}:[ \\t]*"?([^"\\n]+?)"?[ \\t]*$`, "m").exec(frontmatter[1])
  return matched?.[1]?.trim() ?? ""
}

// 页面标题：已声明 title 取 frontmatter，否则取首个 H1
function pageTitle(file) {
  return pageFrontmatterValue(read(file), "title") || firstH1(file)
}

if (existsSync(join(root, "docs"))) {
  // 能力矩阵：行首「显示名（标识）」按标识定位 docs/cli/<标识>.md，文案须等于该页标题
  // 多页域（docs）、非页面能力（隐私脱敏 / Node API）与无标识行无法唯一定位，跳过
  function checkCapabilityMatrix(file, heading) {
    const section = new RegExp(`## ${heading}\\n([\\s\\S]*?)\\n## `).exec(read(file))?.[1] ?? ""
    if (!section) return
    for (const line of section.split("\n")) {
      if (!/^\|/.test(line)) continue
      const cells = line.replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim())
      const matched = /^(.+?)（([a-z0-9-]+)）$/.exec(cells[0] ?? "")
      if (!matched) continue
      const label = cells[0]
      const page = `docs/cli/${matched[2]}.md`
      if (!existsSync(join(root, page))) continue
      const title = pageTitle(page)
      if (label !== title) errors.push(`${file} 的能力矩阵文案「${label}」≠ 目标页标题「${title}」（${page}）`)
    }
  }

  if (existsSync(join(root, "README.md"))) checkCapabilityMatrix("README.md", "✨ 能力矩阵")

  // 两份文档索引不做生成，但目标页集合必须一致：新增页面只登记一处即失败
  function readIndexPages(file) {
    const section = /## (?:📚 )?文档(?:索引)?\n([\s\S]*?)\n## /.exec(read(file))?.[1] ?? ""
    if (!section) {
      errors.push(`${file} 缺少「文档索引」小节`)
      return new Set()
    }
    const baseDir = file.includes("/") ? file.slice(0, file.lastIndexOf("/")) : "."
    const pages = new Set()
    for (const matched of section.matchAll(/\[[^\]]+\]\(([^)\s]+)\)/g)) {
      const href = matched[1]
      if (href.startsWith("#") || /^[a-z]+:\/\//i.test(href)) continue
      const clean = href.split("#")[0].replace(/\/+$/, "")
      if (!clean) continue
      const joined = clean.startsWith("./")
        ? baseDir === "."
          ? clean.slice(2)
          : `${baseDir}/${clean.slice(2)}`
        : clean.startsWith("/")
          ? `docs${clean}`
          : clean
      const rel = joined.replace(/^\.\//, "")
      // 目录与同名 .md 并存时取页面文件，避免把 docs/cli 记成目录
      const page = [rel, `${rel}.md`, `${rel}/index.md`].find(
        (candidate) => existsSync(join(root, candidate)) && statSync(join(root, candidate)).isFile(),
      )
      if (!page) {
        errors.push(`${file} 的文档索引 ${href} 指向不存在的页面`)
        continue
      }
      pages.add(page)
    }
    return pages
  }
  // 假现场可能只有 docs 子页而没有两份索引：缺任一份即跳过集合比对
  if (existsSync(join(root, "README.md")) && existsSync(join(root, "docs", "index.md"))) {
    const [readmeIndex, docsIndex] = ["README.md", "docs/index.md"].map(readIndexPages)
    for (const page of readmeIndex) {
      if (!docsIndex.has(page)) errors.push(`README.md 文档索引列出的 ${page} 不在 docs/index.md 文档索引中`)
    }
    for (const page of docsIndex) {
      if (!readmeIndex.has(page)) errors.push(`docs/index.md 文档索引列出的 ${page} 不在 README.md 文档索引中`)
    }
  }
}

// 事实注册表（C-48）：只校验结构，不解析散文路径——与本条「生成器不得正则解析源码结构」同口径
const CONVENTIONS_COMMON = ".tasks/conventions/common.md"
if (existsSync(join(root, CONVENTIONS_COMMON))) {
  const section = /## C-48\.[^\n]*\n([\s\S]*)$/.exec(read(CONVENTIONS_COMMON))?.[1]
  if (!section) {
    errors.push(`${CONVENTIONS_COMMON} 缺少 C-48「单一真源与事实注册表」小节`)
  } else {
    const factRows = []
    for (const line of section.split("\n")) {
      const cells = line.split("|").slice(1, -1).map((cell) => cell.trim())
      if (cells.length === 6 && /^F-\d+$/.test(cells[0])) factRows.push(cells)
    }
    if (factRows.length === 0) {
      errors.push(`${CONVENTIONS_COMMON} 的 C-48 缺少事实行（| F-<n> | … |，六列）`)
    } else {
      const ids = factRows.map((cells) => Number(cells[0].slice(2)))
      if (new Set(ids).size !== ids.length) errors.push(`${CONVENTIONS_COMMON} 的事实注册表 ID 有重复`)
      for (const [index, id] of ids.entries()) {
        if (id !== index + 1) {
          errors.push(`${CONVENTIONS_COMMON} 的事实注册表 ID 须从 F-1 连续递增：第 ${index + 1} 行为 F-${id}`)
          break
        }
      }
      for (const cells of factRows) {
        if (cells[5] !== "—" && !/^B[0-3]/.test(cells[5])) {
          errors.push(`${CONVENTIONS_COMMON} 的 ${cells[0]} 批次须以 B0–B3 开头或记「—」：${cells[5]}`)
        }
      }
    }
  }
}

// 规范归属（AGENTS 质量门）：索引行必须写「何时适用：一句话要求」，纯「采用…」指针无法被 AI 路由
const CONVENTIONS_INDEX = ".tasks/conventions/index.md"
if (existsSync(join(root, CONVENTIONS_INDEX))) {
  const lines = read(CONVENTIONS_INDEX).split("\n")
  const headerIndex = lines.findIndex((line) => /^\|\s*ID\s*\|\s*规则\s*\|\s*当前语义\s*\|\s*归属\s*\|\s*单一事实源\s*\|/.test(line))
  if (headerIndex >= 0) {
    // 表头下一行为分隔行，数据从再下一行开始；遇到非表格行即结束
    for (let index = headerIndex + 2; index < lines.length; index++) {
      const line = lines[index]
      if (!line.startsWith("|")) break
      const cells = line.split("|").slice(1, -1).map((cell) => cell.trim())
      if (cells.length !== 5 || !/^C-\d+$/.test(cells[0])) continue
      if (/^(?:本仓口径：)?(?:采用|见)(?:概念|技能)/.test(cells[2])) {
        errors.push(
          `${CONVENTIONS_INDEX} 条目 ${cells[0]} 的「当前语义」是纯指针：须写「何时适用：一句话要求」，细则指向可加载载体`,
        )
      }
    }
  }
}

// 开工闸门（C-2）：条文须为「默认拒绝 + 闸门确认」，防止回退成靠短语枚举推断授权
const GATE_FILE = "skills/fxri-plan-task/references/gate-auth.md"
if (existsSync(join(root, GATE_FILE))) {
  const gateText = read(GATE_FILE)
  for (const phrase of ["默认拒绝", "闸门确认", "不可逆"]) {
    if (!gateText.includes(phrase)) errors.push(`${GATE_FILE} 缺少开工闸门关键短语「${phrase}」`)
  }
  if (/反问后[^\n]*视为确认/.test(gateText)) errors.push(`${GATE_FILE} 仍含「反问后视为确认」的旧判定`)
}

// 概念数量硬编码（C-65）：概念清单以目录为单源，文档不写「N 个概念」；历史 changelog 豁免
function listDocsMarkdown(dir, out = []) {
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`
    if (entry.isDirectory()) {
      if (entry.name === "changelog") continue
      listDocsMarkdown(rel, out)
    } else if (entry.name.endsWith(".md")) {
      out.push(rel)
    }
  }
  return out
}
// 「数字 + 个 … 概念」均属可漂移事实；排除「概念包」这类正当分组表述
const CONCEPT_COUNT_RE = /([0-9]+)\s*个[^\n。]{0,8}概念(?!包)/
const conceptCountFiles = [
  ...(existsSync(join(root, "docs")) ? listDocsMarkdown("docs") : []),
  ...(existsSync(join(root, "README.md")) ? ["README.md"] : []),
]
for (const file of conceptCountFiles) {
  const matched = CONCEPT_COUNT_RE.exec(read(file))
  if (matched) {
    errors.push(`${file} 硬编码概念数量「${matched[0]}」：不写数量，概念清单以 concepts/catalog.json 为单源`)
  }
}

// 包名拼写：错误作用域或前缀会静默出现在文档与帮助文案里；历史归档按不可变口径排除
const PACKAGE_NAME_TYPO = /@xfri\/|@fxrj\/|@fxir\/|@frix\/|xfri-/g
const packageScanExt = /\.(md|ts|mts|cts|js|mjs|cjs|json|snap|yml|yaml|css)$/
function packageScanFiles(rel, out) {
  for (const entry of readdirSync(join(root, rel), { withFileTypes: true })) {
    const next = `${rel}/${entry.name}`
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "dist" || entry.name === ".git") continue
      packageScanFiles(next, out)
    } else if (packageScanExt.test(entry.name)) {
      out.push(next)
    }
  }
}
const packageScanScope = [
  ...["src", "skills", "templates", "scripts", "docs", "concepts", "schemas"].filter((dir) => existsSync(join(root, dir))),
  ...["AGENTS.md", "README.md"].filter((file) => existsSync(join(root, file))),
]
const packageFiles = []
for (const rel of packageScanScope) {
  if (statSync(join(root, rel)).isDirectory()) packageScanFiles(rel, packageFiles)
  else packageFiles.push(rel)
}
for (const file of packageFiles) {
  // 检查器自身要写错误写法作为模式，跳过避免自报
  if (file === "scripts/check-consistency.mjs") continue
  for (const matched of read(file).matchAll(PACKAGE_NAME_TYPO)) {
    errors.push(`${file} 包名拼写错误「${matched[0]}」：应为 @fxri/ 或 fxri-（历史归档不改）`)
  }
}

// 修复提示：按报错类别指向真源文件或同步命令，避免只报事实
function fixHint(error) {
  if (/包名拼写错误/.test(error)) return "改为 @fxri/ 或 fxri-；历史归档按不可变口径保持原样"
  if (/硬编码概念数量/.test(error)) return "删去文案里的数量，概念清单改由 toolkit concept list 查询"
  if (/开工闸门关键短语|反问后.*视为确认/.test(error)) {
    return "按默认拒绝 + 闸门确认模型改写 skills/fxri-plan-task/references/gate-auth.md"
  }
  if (/通用技能规范出现/.test(error)) return "改为实现中立表述：用所在包 / 技能源目录 / 版本工具等角色词，不写产品名、命令与包内路径"
  if (/源码内部符号/.test(error)) return "改为用户可观察的行为表述，不引用本仓源码内部标识；确需引用时先在公开文档 / schema / 模板中登记"
  if (/版本双写位不一致|未声明 metadata\.version/.test(error)) return "运行 toolkit skill bump <技能名> patch 同步 frontmatter 与正文两处版本"
  if (/技能表|skills\/README\.md|docs\/guide\.md/.test(error)) {
    return "以 skills/<名>/SKILL.md 为准改该表对应行；版本先跑 toolkit skill bump <名> patch 再同步"
  }
  if (/references\/|引用的 .* 不存在|链接目标不存在/.test(error)) return "补建该文件，或把引用改为存在的相对路径"
  if (/docs\/cli\.md/.test(error)) return "按 src/command-registry.ts 与 docs/cli/exit-codes.md 补齐该小节"
  if (/site-nav\.json/.test(error)) return "改 docs/site-nav.json 的 link，或补目标页标题 / 锚点"
  if (/文档索引|能力矩阵/.test(error)) return "让 README.md 与 docs/index.md 的索引集合一致；能力矩阵文案改为目标页标题"
  if (/读者向措辞/.test(error)) return "从可复制正文删去该词，说明文字留在围栏外"
  if (/触达/.test(error)) return "在对应任务「影响范围」补一行 - 文档触达：<路径>，或改回已登记路径"
  if (/SKILL\.md 达 .* 超过/.test(error)) return "把流程细节下沉到 references/，入口只留判断与最短步骤"
  if (/AGENTS\.md L\d+ 的命令示例/.test(error)) return "把该处命令改为 node dist/cli.js <域> …（本仓能力自举）；安装指导语句保持原样"
  return "按提示修正上述源文件后重跑 pnpm verify"
}

// 输出：error 阻断，warn 只提示
if (warns.length > 0) {
  console.log("规范一致性检查：")
  for (const warn of warns) console.log(`【warn】${warn}`)
}
if (errors.length > 0) {
  console.error("规范一致性检查：")
  for (const error of errors) {
    console.error(`【error】${error}`)
    console.error(`  ↳ 修复提示：${fixHint(error)}`)
  }
  process.exit(1)
}
console.log(
  `规范一致性检查：${skillNames.length} 个技能版本与用途列一致，references 引用可解析，active 任务触达路径均存在${diffRan ? "；改动比对已执行" : ""}`,
)
