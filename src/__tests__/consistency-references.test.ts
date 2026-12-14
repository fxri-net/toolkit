import { execFileSync, spawnSync } from "node:child_process"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { COMMAND_REGISTRY } from "../command-registry"
import { tempDir } from "./helpers"

// 被测脚本以 process.cwd() 为仓库根，测试用临时目录模拟最小仓库结构并以子进程实跑
const script = join(process.cwd(), "scripts", "check-consistency.mjs")
const fixtures: string[] = []

const skillDoc = [
  "---",
  "name: fxri-demo",
  "metadata:",
  '  version: "1.0.0"',
  "  tier: core",
  "---",
  "",
  "# 演示技能",
  "",
  "> 本技能版本 1.0.0（随 @fxri/toolkit 同批分发）。被问版本时即报此值；与 `toolkit skill status --session` 的预检结果不一致时重读技能正文（技能源见 `toolkit skill status`）。",
  "",
  "细则见 `references/task-spec.md`。",
  "",
].join("\n")

const skillTable = [
  "| 技能 | 版本 | 用途 | 层级 |",
  "| --- | --- | --- | --- |",
  "| [fxri-demo](./fxri-demo/SKILL.md) | 1.0.0 | 演示用技能 | core |",
  "",
].join("\n")

function createFixture(references: Record<string, string>): string {
  const root = tempDir("fxts-tk-consistency-")
  fixtures.push(root)
  const files: Record<string, string> = {
    "skills/fxri-demo/SKILL.md": skillDoc,
    "skills/README.md": skillTable,
    "docs/guide/skills.md": skillTable,
  }
  for (const [rel, content] of Object.entries(references)) files[rel] = content
  for (const [rel, content] of Object.entries(files)) {
    const target = join(root, rel)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, content, "utf8")
  }
  return root
}

afterEach(() => {
  for (const dir of fixtures.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("规范一致性：技能 references 引用", () => {
  it("SKILL 指向的 references 文件缺失时报 error", () => {
    const root = createFixture({})
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("引用的 references/task-spec.md 不存在")
    expect(result.stderr).toContain("修复提示：补建该文件")
  })

  it("references 文件存在时通过", () => {
    const root = createFixture({ "skills/fxri-demo/references/task-spec.md": "# 任务规范\n" })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(0)
    expect(result.stdout).toContain("references 引用可解析")
  })
})

// 技能版本递增：内容改动须同步抬版本，避免只改正文、版本停在旧值
describe("规范一致性：技能版本递增", () => {
  const base = { "skills/fxri-demo/references/task-spec.md": "# 任务规范\n" }
  const git = (root: string, args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" })

  function gitFixture(): string {
    const root = createFixture(base)
    git(root, ["init", "-q"])
    git(root, ["config", "user.name", "测试"])
    git(root, ["config", "user.email", "test@example.com"])
    git(root, ["add", "."])
    git(root, ["commit", "-q", "-m", "初始"])
    return root
  }

  it("内容改动但版本未递增时报 error", () => {
    const root = gitFixture()
    writeFileSync(join(root, "skills/fxri-demo/references/task-spec.md"), "# 任务规范\n\n新增内容\n", "utf8")
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("内容有改动但版本未递增")
  })

  it("同步递增版本后通过", () => {
    const root = gitFixture()
    writeFileSync(join(root, "skills/fxri-demo/references/task-spec.md"), "# 任务规范\n\n新增内容\n", "utf8")
    const skill = join(root, "skills/fxri-demo/SKILL.md")
    const bumped = readFileSync(skill, "utf8")
      .replace('version: "1.0.0"', 'version: "1.0.1"')
      .replace("本技能版本 1.0.0", "本技能版本 1.0.1")
    writeFileSync(skill, bumped, "utf8")
    for (const rel of ["skills/README.md", "docs/guide/skills.md"]) {
      const file = join(root, rel)
      writeFileSync(file, readFileSync(file, "utf8").replace("| 1.0.0 |", "| 1.0.1 |"), "utf8")
    }
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(0)
  })
})

// 版本行预检契约：版本号一致但缺预检路径时仍要拦住，防止技能口径漂移
describe("规范一致性：版本行会话预检契约", () => {
  const base = { "skills/fxri-demo/references/task-spec.md": "# 任务规范\n" }

  it("版本行缺少预检路径时报 error", () => {
    const legacy = skillDoc.replace(
      /^> 本技能版本[^\n]*$/m,
      "> 本技能版本 1.0.0（随 @fxri/toolkit 同批分发）。被问版本时即报此值；与 `toolkit skill status` 的磁盘值不一致，开新会话即可。",
    )
    const root = createFixture({ ...base, "skills/fxri-demo/SKILL.md": legacy })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("版本行未给出会话预检路径")
  })

  it("跨包中立写法放行", () => {
    const neutral = skillDoc.replace(
      /^> 本技能版本[^\n]*$/m,
      "> 本技能版本 1.0.0（随所在技能包同批分发）。被问版本时即报此值；与所在包的技能清单或版本检查结果不一致时重读技能正文。",
    )
    const root = createFixture({ ...base, "skills/fxri-demo/SKILL.md": neutral })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(0)
  })

  it("版本行出现仓库相对路径时报 error", () => {
    const leaked = skillDoc.replace(
      /^> 本技能版本[^\n]*$/m,
      "> 本技能版本 1.0.0（随 @fxri/toolkit 同批分发）。被问版本时即报此值；与 `toolkit skill status --session` 的预检结果不一致时重读 `skills/fxri-demo/SKILL.md`。",
    )
    const root = createFixture({ ...base, "skills/fxri-demo/SKILL.md": leaked })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("版本行含仓库相对路径")
  })
})

// 技能入口中立性：入口随包分发，不得出现本仓规范编号或仓库脚本路径；references 的格式示例不受限
describe("规范一致性：技能入口中立性", () => {
  const base = { "skills/fxri-demo/references/task-spec.md": "# 任务规范\n" }
  const withBody = (body: string) => skillDoc.replace("细则见 `references/task-spec.md`。", body)

  it("入口出现本仓规范编号时报 error", () => {
    const root = createFixture({ ...base, "skills/fxri-demo/SKILL.md": withBody("行序按名称升序（C-70）。") })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("本仓规范编号")
  })

  it("入口出现仓库脚本路径时报 error", () => {
    const root = createFixture({ ...base, "skills/fxri-demo/SKILL.md": withBody("对齐口径见 scripts/check-demo.mjs。") })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("仓库脚本路径")
  })

  it("references 里的格式示例不受影响", () => {
    const root = createFixture({ ...base, "skills/fxri-demo/references/spec.md": "索引示例：`C-1`\n" })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(0)
  })
})

// C-49 离线自包含：正文远端链接、越界相对链接、无兜底的兄弟技能引用都要能拦住
describe("规范一致性：技能离线自包含（C-49）", () => {
  const base = { "skills/fxri-demo/references/task-spec.md": "# 任务规范\n" }
  const withBody = (body: string) => skillDoc.replace("细则见 `references/task-spec.md`。", body)

  it("frontmatter source、标注可选的外链与本地链接均放行", () => {
    const doc = withBody("细则见 `references/task-spec.md`；在线说明为可选补充：[FAQ](https://example.com/faq)。")
    const root = createFixture({ ...base, "skills/fxri-demo/SKILL.md": doc })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(0)
  })

  it("正文出现未标注可选的远端链接时报 error", () => {
    const root = createFixture({ ...base, "skills/fxri-demo/SKILL.md": withBody("细则见 https://example.com/guide。") })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("未标注可选的远端链接")
  })

  it("链接指向未随包分发的路径时报 error", () => {
    const root = createFixture({
      ...base,
      "docs/extra.md": "# 额外\n",
      "skills/fxri-demo/SKILL.md": withBody("细则见 [extra](../../docs/extra.md)。"),
    })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("未随包分发")
  })

  it("兄弟技能引用无兜底时报 error", () => {
    const root = createFixture({ ...base, "skills/fxri-demo/SKILL.md": withBody("口径见 `../fxri-other/references/spec.md`。") })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("缺少「技能源 / 包内真源」兜底")
  })

  it("兄弟技能引用带兜底时放行", () => {
    const body = "口径见 `../fxri-other/references/spec.md`；兄弟路径不存在时读 toolkit skill status 打印的技能源目录。"
    const root = createFixture({ ...base, "skills/fxri-demo/SKILL.md": withBody(body) })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(0)
  })
})

// 源码内部符号泄漏：随包技能正文只写行为表述，不引用源码仓内部标识
describe("规范一致性：随包技能不写源码内部符号", () => {
  const base = { "skills/fxri-demo/references/task-spec.md": "# 任务规范\n" }

  it("引用源码声明的内部符号时报 error", () => {
    const root = createFixture({
      ...base,
      "src/demo.ts": "export const DEMO_INTERNAL_LIMIT = 10\n",
      "skills/fxri-demo/references/task-spec.md": "# 任务规范\n\n上限为 `DEMO_INTERNAL_LIMIT`。\n",
    })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("源码内部符号")
  })

  it("公开文档已登记的符号放行", () => {
    const root = createFixture({
      ...base,
      "src/demo.ts": "export const DEMO_PUBLIC_LIMIT = 10\n",
      "docs/demo.md": "DEMO_PUBLIC_LIMIT 是公开上限。\n",
      "skills/fxri-demo/references/task-spec.md": "# 任务规范\n\n上限为 `DEMO_PUBLIC_LIMIT`。\n",
    })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(0)
  })
})

// 站点导航锚点：锚点按标题归一比对，写错即报 error（页面标题见 docs/faq.md 的 H2）
const faqDoc = ["# 常见问题", "", "## 安装与环境", "", "### 示例问题", "", "略。", ""].join("\n")

function navDoc(anchor: string): string {
  return JSON.stringify(
    {
      nav: [],
      sidebar: [
        {
          text: "帮助",
          items: [{ text: "常见问题", collapsed: false, items: [{ text: "安装与环境", link: `/faq#${anchor}` }] }],
        },
      ],
    },
    null,
    2,
  )
}

describe("规范一致性：站点导航锚点", () => {
  const base = { "skills/fxri-demo/references/task-spec.md": "# 任务规范\n", "docs/faq.md": faqDoc }

  it("锚点与页面标题一致时通过", () => {
    const root = createFixture({ ...base, "docs/site-nav.json": navDoc("安装与环境") })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(0)
  })

  it("锚点写错时报 error 并指出该锚点", () => {
    const root = createFixture({ ...base, "docs/site-nav.json": navDoc("安装与配境") })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("/faq#安装与配境")
  })

  it("近似但不等于标题的锚点同样报 error（判据取等值）", () => {
    const root = createFixture({ ...base, "docs/site-nav.json": navDoc("安装") })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("/faq#安装")
  })

  it("locales 分支里的锚点同样参与校验", () => {
    const locales = JSON.stringify({
      locales: {
        root: {
          nav: [],
          sidebar: [{ text: "帮助", items: [{ text: "常见问题", items: [{ text: "安装与环境", link: "/faq#安装与配境" }] }] }],
        },
      },
    })
    const root = createFixture({ ...base, "docs/site-nav.json": locales })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("/faq#安装与配境")
  })
})

// CLI 入口矩阵、术语表与退出码：缺小节或缺行即报 error；假现场没有 docs/cli.md 时跳过
// 术语真源已迁到 docs/glossary.md：CLI 页只留指向，术语行在词汇表页校验
function cliDoc(options: { domains?: string[] } = {}): string {
  const domains = options.domains ?? ["task", "skill", "rule", "config", "convention", "docs", "scope", "usage"]
  return [
    "# CLI 参考",
    "",
    "## 裸命令入口",
    "",
    "| 域 | 说明 |",
    "| --- | --- |",
    ...domains.map((domain) => `| \`toolkit ${domain}\` | 示例 |`),
    "",
    "## 术语表",
    "",
    "术语见[术语表 · CLI 参数与机器键](./glossary#cli-参数与机器键)。",
    "",
    "## 退出码",
    "",
    "退出码以[退出码与解析错误](./cli/exit-codes)为单一真源。",
    "",
    "## 相关页面",
    "",
  ].join("\n")
}

// 词汇表页：CLI 参数与机器键小节须含规定术语行
function glossaryDoc(options: { terms?: string[] } = {}): string {
  const terms = options.terms ?? ["层", "面", "名单", "预演", "确认", "来源", "目标", "范围"]
  return [
    "# 术语表（glossary）",
    "",
    "## CLI 参数与机器键",
    "",
    "| 术语 | 含义 | 出现位置 |",
    "| --- | --- | --- |",
    ...terms.map((term) => `| ${term} | 示例 | 示例 |`),
    "",
    "## 同义词边界",
    "",
    "- 示例。",
    "",
  ].join("\n")
}

// 退出码页：数值表由生成器维护，检查器只要求标记存在
const exitDoc = ["# 退出码", "", "<!-- toolkit:exit-codes:start -->", "<!-- toolkit:exit-codes:end -->", ""].join("\n")

// 命令注册表假现场：域清单从注册表派生，每个域至少登记一条子命令
const registryFixture = [
  "export const COMMAND_REGISTRY = [",
  ...["task", "skill", "rule", "config", "convention", "docs", "scope", "usage"].flatMap((domain) => [
    `  { path: "${domain}", stage: "current" },`,
    `  { path: "${domain} demo", stage: "current" },`,
  ]),
  "]",
  "",
].join("\n")

describe("规范一致性：CLI 入口矩阵与术语表", () => {
  const base = { "skills/fxri-demo/references/task-spec.md": "# 任务规范\n", "docs/cli/exit-codes.md": exitDoc, "src/command-registry.ts": registryFixture }

  it("入口矩阵、术语表与退出码单源齐全时通过", () => {
    const root = createFixture({ ...base, "docs/cli.md": cliDoc(), "docs/glossary.md": glossaryDoc() })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(0)
  })

  it("入口矩阵缺域时报 error 并指出域名", () => {
    const root = createFixture({ ...base, "docs/cli.md": cliDoc({ domains: ["task", "skill"] }) })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("裸命令入口缺少 `toolkit rule`")
  })

  it("术语表缺术语时报 error", () => {
    const root = createFixture({
      ...base,
      "docs/cli.md": cliDoc(),
      "docs/glossary.md": glossaryDoc({ terms: ["层", "面"] }),
    })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("术语表缺少「预演」")
  })

  it("cli.md 未引用退出码单一真源时报 error", () => {
    const doc = cliDoc().replace("./cli/exit-codes", "./cli/something")
    const root = createFixture({ ...base, "docs/cli.md": doc })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("未引用退出码单一真源")
  })

  it("退出码页缺生成标记时报 error", () => {
    const root = createFixture({ ...base, "docs/cli.md": cliDoc(), "docs/cli/exit-codes.md": "# 退出码\n" })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("缺少生成标记")
  })
})

// 规则块只放业务文本：读者向措辞出现即报 error，锚点行不参与扫描
const ruleBase = { "skills/fxri-demo/references/task-spec.md": "# 任务规范\n" }
const moduleDoc = (body: string) => ["> 规则更新时间 2026-11-20 11:52", "", "## 演示", "", body, ""].join("\n")
const pageDoc = (body: string) =>
  ["# 演示", "", "````markdown", "> 规则更新时间 2026-11-20 11:52", "", "## 演示", "", body, "````", ""].join("\n")

// 页面构造：title 与 H1 分写，供能力矩阵用例复用
const titledPage = (title: string, h1: string) => ["---", `title: ${title}`, "---", "", `# ${h1}`, ""].join("\n")

// 能力矩阵：行首「显示名（标识）」按标识校对 docs/cli/<标识>.md 的标题
const matrixReadme = (label: string) =>
  [
    "# 方弦工具集",
    "",
    "## ✨ 能力矩阵",
    "",
    "| 能力 | 适用场景 | 文档 |",
    "| --- | --- | --- |",
    `| ${label} | 示例 | 无 |`,
    "",
    "## 📚 文档",
    "",
    "| 文档 | 适合谁 |",
    "| --- | --- |",
    "| [示例页](./docs/demo.md) | 示例 |",
    "",
    "## 其他",
    "",
  ].join("\n")

describe("规范一致性：能力矩阵文案", () => {
  it("能力矩阵文案与 CLI 页标题一致时通过", () => {
    const root = createFixture({
      "skills/fxri-demo/references/task-spec.md": "# 任务规范\n",
      "docs/demo.md": titledPage("示例页", "示例页"),
      "docs/cli/demo.md": titledPage("示例能力（demo）", "示例能力（demo）"),
      "README.md": matrixReadme("示例能力（demo）"),
    })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status, result.stderr).toBe(0)
  })

  it("能力矩阵文案与 CLI 页标题不一致时报 error", () => {
    const root = createFixture({
      "skills/fxri-demo/references/task-spec.md": "# 任务规范\n",
      "docs/demo.md": titledPage("示例页", "示例页"),
      "docs/cli/demo.md": titledPage("其他能力（demo）", "其他能力（demo）"),
      "README.md": matrixReadme("示例能力（demo）"),
    })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("README.md 的能力矩阵文案「示例能力（demo）」")
  })
})

// README 能力矩阵：每个当前顶层命令域都必须出现（按「显示名（标识）」中的标识匹配）
describe("规范一致性：README 能力矩阵覆盖全部命令域", () => {
  it("命令注册表中的当前顶层域都在矩阵里有一行", () => {
    const readme = readFileSync(join(process.cwd(), "README.md"), "utf8")
    const matrix = (readme.split("## ✨ 能力矩阵")[1] ?? "").split("\n## ")[0] ?? ""
    const labels = new Set([...matrix.matchAll(/^\| [^|\n]*（([a-z][a-z0-9-]*)）/gm)].map((match) => match[1] as string))
    const domains = COMMAND_REGISTRY.filter(
      (entry) => entry.stage === "current" && !entry.deprecatesTo && !entry.path.includes(" ") && entry.path !== "help",
    ).map((entry) => entry.path)
    expect(domains.filter((domain) => !labels.has(domain))).toEqual([])
  })
})

describe("规范一致性：规则块读者向措辞", () => {
  it("业务文本通过", () => {
    const root = createFixture({ ...ruleBase, "templates/rules/demo.md": moduleDoc("- 提交默认需确认，细节以技能为准。") })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(0)
  })

  it("模块正文出现「本模块」时报 error 并指出文件", () => {
    const root = createFixture({ ...ruleBase, "templates/rules/demo.md": moduleDoc("> 本模块暂无对应技能。") })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("templates/rules/demo.md")
    expect(result.stderr).toContain("本模块")
  })

  it("规则页围栏块出现「文档站」时报 error", () => {
    const root = createFixture({ ...ruleBase, "docs/rules/demo.md": pageDoc("细节见文档站。") })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("docs/rules/demo.md")
    expect(result.stderr).toContain("文档站")
  })

  it("「文本文件」属正常业务词，不误报「本文」", () => {
    const root = createFixture({ ...ruleBase, "templates/rules/demo.md": moduleDoc("脚本与文本文件按读取方定字节形态。") })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(0)
  })
})

// 规范归属：索引行必须是「何时适用：一句话要求」，纯「采用…」指针无法被 AI 路由
describe("规范一致性：规范归属路由写法", () => {
  const base = { "skills/fxri-demo/references/task-spec.md": "# 任务规范\n" }
  const indexDoc = (semantic: string, source = "[catalog.json](../../concepts/catalog.json)") =>
    [
      "<!-- toolkit-conventions: v3.0 -->",
      "# 项目协作规范索引",
      "",
      "| ID | 规则 | 当前语义 | 归属 | 单一事实源 |",
      "| --- | --- | --- | --- | --- |",
      `| C-1 | 演示规则 | ${semantic} | common | ${source} |`,
      "",
    ].join("\n")

  it("路由句加技能指针时通过", () => {
    const semantic = "改配置时：无法采纳须告警并说明回落；细则见技能 fxri-demo"
    const root = createFixture({ ...base, ".tasks/conventions/index.md": indexDoc(semantic, "[fxri-demo](../../skills/fxri-demo/SKILL.md)") })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status, result.stderr).toBe(0)
  })

  it("纯「采用概念」式指针报 error", () => {
    const root = createFixture({ ...base, ".tasks/conventions/index.md": indexDoc("本仓口径：采用概念「单一真源」") })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("纯指针")
  })

  it("纯「采用技能」式指针同样报 error", () => {
    const semantic = "本仓口径：采用技能 fxri-demo"
    const root = createFixture({ ...base, ".tasks/conventions/index.md": indexDoc(semantic, "[fxri-demo](../../skills/fxri-demo/SKILL.md)") })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("纯指针")
  })
})

// 事实注册表（C-48）：只校验结构——小节存在、ID 连续、批次合法；不解析 owner 散文路径
function factsDoc(ids: string[], batch = "B1"): string {
  return [
    "# 全端通用规范（common）",
    "",
    "## C-48. 单一真源与事实注册表",
    "",
    "| ID | 事实 | owner | 手段 | 补强 | 批次 |",
    "| --- | --- | --- | --- | --- | --- |",
    ...ids.map((id) => `| ${id} | 示例事实 | \`src/a.ts\` | 派生 | — | ${batch} |`),
    "",
  ].join("\n")
}

describe("规范一致性：事实注册表结构", () => {
  const base = { "skills/fxri-demo/references/task-spec.md": "# 任务规范\n" }

  it("ID 连续、批次合法时通过", () => {
    const root = createFixture({ ...base, ".tasks/conventions/common.md": factsDoc(["F-1", "F-2"]) })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(0)
  })

  it("ID 不连续时报 error", () => {
    const root = createFixture({ ...base, ".tasks/conventions/common.md": factsDoc(["F-1", "F-3"]) })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("须从 F-1 连续递增")
  })

  it("缺少 C-48 小节时报 error", () => {
    const doc = ["# 全端通用规范（common）", "", "## C-47. 其它", "", "略。", ""].join("\n")
    const root = createFixture({ ...base, ".tasks/conventions/common.md": doc })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("缺少 C-48")
  })

  it("批次非法时报 error", () => {
    const root = createFixture({ ...base, ".tasks/conventions/common.md": factsDoc(["F-1"], "B9") })
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("批次须以 B0–B3 开头")
  })
})
