// 规范载体形态告警：旧单文件提示迁移、目录形态缺 index.md 提示补齐、v2 良构不告警、形态异常交人工确认
// 入口层告警：壳标记与当前 toolkit 不一致 / 壳被 gitignore 覆盖；均软告警，不读条文内容
import { describe, it, expect } from "vitest"
import { execSync } from "node:child_process"
import { writeFileSync, mkdirSync, rmSync, symlinkSync } from "node:fs"
import { join } from "node:path"
import { validateTasks } from "../tasks/validate"
import { CARRIER_MARKER, HISTORY_TABLE_HEADER, HISTORY_TITLE, INDEX_TABLE_LINES, idOf } from "../conventions/format"
import { buildEntryShell, ENTRY_SHELL_NAME, SKILL_ENTRY } from "../conventions/entry"
import { tempDir } from "./helpers"

const warnTexts = (dir: string, cwd?: string) => validateTasks(dir, cwd).issues.filter((i) => i.level === "warn").map((i) => i.message)

// 空临时目录（作为 cwd 隔离入口层探测，避免读到本仓库真实壳）
function makeTmp(prefix: string): string {
  return tempDir(prefix)
}

const header = "---\nowner: 唐启云\nstatus: 待办\ncreated: 20260904\nupdated: 20260904\ncompleted: ''\ndepends_on: []\nscope: x\n---\n\n# t\n"

describe("规范载体形态告警", () => {
  it("旧单文件 conventions.md 提示迁移，且不被误判为游离任务文件", () => {
    const dir = tempDir("fxts-tk-conv-legacy-")
    mkdirSync(join(dir, "active"), { recursive: true })
    writeFileSync(join(dir, "conventions.md"), "# 项目协作规范\n", "utf8")

    const warns = warnTexts(dir)
    expect(warns.filter((m) => m.includes("建议迁移为 conventions/ 目录形态"))).toHaveLength(1)
    expect(warns.some((m) => m.includes("游离于 active/ 之外"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })

  it("目录形态缺 index.md 提示补齐", () => {
    const dir = tempDir("fxts-tk-conv-noindex-")
    mkdirSync(join(dir, "active"), { recursive: true })
    mkdirSync(join(dir, "conventions"), { recursive: true })
    writeFileSync(join(dir, "conventions", "web.md"), "# web 规范\n", "utf8")

    const warns = warnTexts(dir)
    expect(warns.filter((m) => m.includes("缺 index.md"))).toHaveLength(1)
    rmSync(dir, { recursive: true, force: true })
  })

  it("新旧并存时提示清理旧文件，目录形态完整时无规范载体告警", () => {
    const dir = tempDir("fxts-tk-conv-both-")
    mkdirSync(join(dir, "active", "202609"), { recursive: true })
    writeFileSync(join(dir, "active", "202609", "20260904-唐启云-正常任务.md"), header, "utf8")
    writeFileSync(join(dir, "conventions.md"), "# 旧规范\n", "utf8")
    mkdirSync(join(dir, "conventions"), { recursive: true })
    writeFileSync(join(dir, "conventions", "index.md"), "# 项目协作规范索引\n", "utf8")

    const warns = warnTexts(dir)
    expect(warns.filter((m) => m.includes("建议清理"))).toHaveLength(1)
    expect(warns.some((m) => m.includes("缺 index.md"))).toBe(false)
    expect(warns.some((m) => m.includes("游离于 active/ 之外"))).toBe(false)

    // 清理旧文件后即无任何规范载体告警（分册与 index.md 均不触发游离文件误报）
    rmSync(join(dir, "conventions.md"))
    writeFileSync(join(dir, "conventions", "web.md"), "# web 规范\n", "utf8")
    const after = warnTexts(dir)
    expect(after.filter((m) => m.includes("conventions"))).toEqual([])
    rmSync(dir, { recursive: true, force: true })
  })
})

// 良构载体假现场：首行标记 + history.md + 索引表为 v3 五列（首列为稳定 ID）
const V2_INDEX = `${CARRIER_MARKER}
# 项目协作规范索引

## 一、端清单

| 端名 | 说明 |
| --- | --- |

## 二、索引

${INDEX_TABLE_LINES}
| ${idOf(1)} | 四级时间源 | 建档时：当场打点优先 | common | [common.md](./common.md) |
`

describe("规范载体 v2 形态告警", () => {
  it("v2 良构不告警，v1 合法存量同样不告警", () => {
    const dir = makeTmp("fxts-tk-conv-v2-")
    const cwd = makeTmp("fxts-tk-conv-v2-cwd-")
    mkdirSync(join(dir, "active"), { recursive: true })
    mkdirSync(join(dir, "conventions"), { recursive: true })
    writeFileSync(join(dir, "conventions", "index.md"), V2_INDEX, "utf8")
    writeFileSync(join(dir, "conventions", "history.md"), `${HISTORY_TITLE}\n`, "utf8")

    const warns = warnTexts(dir, cwd)
    expect(warns.filter((m) => m.includes("规范载体"))).toEqual([])

    rmSync(dir, { recursive: true, force: true })
    rmSync(cwd, { recursive: true, force: true })
  })

  it("标为 v2 却缺 history.md 时告警并指向 conventions upgrade", () => {
    const dir = makeTmp("fxts-tk-conv-v2nohist-")
    const cwd = makeTmp("fxts-tk-conv-v2nohist-cwd-")
    mkdirSync(join(dir, "active"), { recursive: true })
    mkdirSync(join(dir, "conventions"), { recursive: true })
    writeFileSync(join(dir, "conventions", "index.md"), V2_INDEX, "utf8")

    const warns = warnTexts(dir, cwd)
    expect(warns.filter((m) => m.includes("toolkit convention upgrade"))).toHaveLength(1)
    rmSync(dir, { recursive: true, force: true })
    rmSync(cwd, { recursive: true, force: true })
  })

  it("有 history.md 但索引表首列仍为序号时告警并交人工确认", () => {
    const dir = makeTmp("fxts-tk-conv-abnormal-")
    const cwd = makeTmp("fxts-tk-conv-abnormal-cwd-")
    mkdirSync(join(dir, "active"), { recursive: true })
    mkdirSync(join(dir, "conventions"), { recursive: true })
    writeFileSync(join(dir, "conventions", "index.md"), "# 项目协作规范索引\n\n| # | 规则 | 当前语义 |\n| --- | --- | --- |\n| 1 | 甲 | 乙 |\n", "utf8")
    writeFileSync(join(dir, "conventions", "history.md"), `${HISTORY_TITLE}\n`, "utf8")

    const warns = warnTexts(dir, cwd)
    expect(warns.filter((m) => m.includes("形态异常") && m.includes("请人工确认"))).toHaveLength(1)
    rmSync(dir, { recursive: true, force: true })
    rmSync(cwd, { recursive: true, force: true })
  })
})

describe("入口壳告警", () => {
  it("多壳标记与当前 toolkit 不一致（含无标记）时合并为一条，逐壳内联仓库相对路径与标记版本", () => {
    const dir = makeTmp("fxts-tk-conv-shell-")
    const cwd = makeTmp("fxts-tk-conv-shell-cwd-")
    mkdirSync(join(dir, "active"), { recursive: true })
    const writeShell = (skillDir: string, content: string) => {
      const target = join(cwd, skillDir, ENTRY_SHELL_NAME)
      mkdirSync(target, { recursive: true })
      writeFileSync(join(target, SKILL_ENTRY), content, "utf8")
    }
    writeShell(".trae/skills", `---\nname: ${ENTRY_SHELL_NAME}\n---\n\n<!-- toolkit-conventions-entry: v1.0 -->\n`)
    writeShell(".windsurf/skills", `---\nname: ${ENTRY_SHELL_NAME}\n---\n\n无标记壳\n`)
    writeShell(".claude/skills", buildEntryShell())

    const warns = warnTexts(dir, cwd)
    const versionWarns = warns.filter((m) => m.includes("入口壳标记与当前 toolkit"))
    expect(versionWarns).toHaveLength(1)
    expect(versionWarns[0]).toContain("共 2 处")
    expect(versionWarns[0]).toContain(`.trae/skills/${ENTRY_SHELL_NAME}/${SKILL_ENTRY}（标记 v1.0）`)
    expect(versionWarns[0]).toContain(`.windsurf/skills/${ENTRY_SHELL_NAME}/${SKILL_ENTRY}（标记 无）`)
    // 版本一致的壳不进告警
    expect(versionWarns[0]).not.toContain(".claude/skills")
    // 落点须为仓库根相对路径，不得把本机绝对路径写进告警
    expect(warns.some((m) => m.includes(cwd.replace(/\\/g, "/")))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
    rmSync(cwd, { recursive: true, force: true })
  })

  it("单壳标记版本不一致时保留逐壳文案", () => {
    const dir = makeTmp("fxts-tk-conv-shellone-")
    const cwd = makeTmp("fxts-tk-conv-shellone-cwd-")
    mkdirSync(join(dir, "active"), { recursive: true })
    const target = join(cwd, ".trae", "skills", ENTRY_SHELL_NAME)
    mkdirSync(target, { recursive: true })
    writeFileSync(join(target, SKILL_ENTRY), `---\nname: ${ENTRY_SHELL_NAME}\n---\n\n<!-- toolkit-conventions-entry: v1.0 -->\n`, "utf8")

    const warns = warnTexts(dir, cwd)
    expect(warns.filter((m) => m.includes(`入口壳标记 v1.0，与当前 toolkit`))).toHaveLength(1)
    rmSync(dir, { recursive: true, force: true })
    rmSync(cwd, { recursive: true, force: true })
  })

  it("正文与模板同一时，CRLF 行尾或末尾多空行不报正文漂移；正文真改动仍报", () => {
    const dir = makeTmp("fxts-tk-conv-shelleol-")
    const cwd = makeTmp("fxts-tk-conv-shelleol-cwd-")
    mkdirSync(join(dir, "active"), { recursive: true })
    const target = join(cwd, ".agents", "skills", ENTRY_SHELL_NAME)
    mkdirSync(target, { recursive: true })
    const shellFile = join(target, SKILL_ENTRY)

    // Windows 检出形态 + 末尾多余空行：模板正文未变，不得报「正文与当前模板不一致」
    writeFileSync(shellFile, `${buildEntryShell().replace(/\n/g, "\r\n")}\r\n`, "utf8")
    expect(warnTexts(dir, cwd).filter((m) => m.includes("正文与当前模板不一致"))).toHaveLength(0)

    // 正文真被改过：仍须报出，避免归一化把真实漂移一起吞掉
    writeFileSync(shellFile, `${buildEntryShell()}\n人工补的一行\n`, "utf8")
    expect(warnTexts(dir, cwd).filter((m) => m.includes("正文与当前模板不一致"))).toHaveLength(1)
    rmSync(dir, { recursive: true, force: true })
    rmSync(cwd, { recursive: true, force: true })
  })

  it("--dir 指向其他仓库时按任务目录所属仓库查找入口壳，不受 cwd 影响", () => {
    const repo = makeTmp("fxts-tk-conv-shellrepo-")
    const otherCwd = makeTmp("fxts-tk-conv-shellrepo-cwd-")
    mkdirSync(join(repo, ".tasks", "active"), { recursive: true })
    writeFileSync(join(repo, "package.json"), "{}\n", "utf8")
    const target = join(repo, ".agents", "skills", ENTRY_SHELL_NAME)
    mkdirSync(target, { recursive: true })
    writeFileSync(join(target, SKILL_ENTRY), `---\nname: ${ENTRY_SHELL_NAME}\n---\n\n无标记壳\n`, "utf8")

    const warns = warnTexts(join(repo, ".tasks"), otherCwd)
    expect(warns.some((m) => m.includes("入口壳标记"))).toBe(true)
    rmSync(repo, { recursive: true, force: true })
    rmSync(otherCwd, { recursive: true, force: true })
  })

  // 真 git 用例：子进程启动在高负载下会超过 vitest 默认 5s，单例放宽，全局 testTimeout 保持默认
  it("壳路径被 gitignore 覆盖时告警并内联落点路径", { timeout: 15000 }, () => {
    const dir = makeTmp("fxts-tk-conv-shellign-")
    const cwd = makeTmp("fxts-tk-conv-shellign-cwd-")
    mkdirSync(join(dir, "active"), { recursive: true })
    execSync("git init -q", { cwd })
    writeFileSync(join(cwd, ".gitignore"), ".trae/skills/\n", "utf8")
    const target = join(cwd, ".trae", "skills", ENTRY_SHELL_NAME)
    mkdirSync(target, { recursive: true })
    writeFileSync(join(target, SKILL_ENTRY), buildEntryShell(), "utf8")

    const warns = warnTexts(dir, cwd)
    const ignored = warns.filter((m) => m.includes("被 gitignore 覆盖"))
    expect(ignored).toHaveLength(1)
    expect(ignored[0]).toContain(`.trae/skills/${ENTRY_SHELL_NAME}/${SKILL_ENTRY}`)
    rmSync(dir, { recursive: true, force: true })
    rmSync(cwd, { recursive: true, force: true })
  })
})

describe("本地配置忽略告警", () => {
  it("本地配置命中上层目录时按相对 cwd 路径展示", { timeout: 15000 }, () => {
    const repo = makeTmp("fxts-tk-conv-localcfg-")
    const app = join(repo, "app")
    const dir = join(app, ".tasks")
    mkdirSync(join(dir, "active"), { recursive: true })
    execSync("git init -q", { cwd: repo })
    // 本地配置位于仓库根（上层目录）、未被忽略，应告警并展示相对 cwd 的 ../ 路径
    writeFileSync(join(repo, ".toolkitrc.local.json"), "{}\n", "utf8")

    const issues = validateTasks(dir, app).issues.filter((i) => i.level === "warn" && i.message.includes("本地配置文件未被 gitignore 覆盖"))
    expect(issues).toHaveLength(1)
    expect(issues[0]!.file).toBe("../.toolkitrc.local.json")
    expect(issues[0]!.message).toContain("toolkit task init")
    rmSync(repo, { recursive: true, force: true })
  })
})

describe("表格形态告警", () => {
  it("载体表格被列对齐填充时告警并指向 conventions format，落点为任务区相对路径", () => {
    const dir = makeTmp("fxts-tk-conv-table-")
    const cwd = makeTmp("fxts-tk-conv-table-cwd-")
    mkdirSync(join(dir, "active"), { recursive: true })
    mkdirSync(join(dir, "conventions"), { recursive: true })
    const index =
      [
        CARRIER_MARKER,
        "# 项目协作规范索引",
        "",
        "## 二、索引",
        "",
        ...INDEX_TABLE_LINES.split("\n"),
        `| ${idOf(1)}     | 四级时间源   | 当场打点优先   | common   | common.md |`,
      ].join("\n") + "\n"
    writeFileSync(join(dir, "conventions", "index.md"), index, "utf8")
    writeFileSync(join(dir, "conventions", "history.md"), `${HISTORY_TITLE}\n`, "utf8")

    const issues = validateTasks(dir, cwd).issues.filter((i) => i.level === "warn" && i.message.includes("表格存在列对齐填充"))
    expect(issues).toHaveLength(1)
    expect(issues[0]!.file).toBe("conventions/index.md")
    expect(issues[0]!.line).toBe(8)
    expect(issues[0]!.message).toContain("toolkit convention format")
    rmSync(dir, { recursive: true, force: true })
    rmSync(cwd, { recursive: true, force: true })
  })

  it("表格均为紧凑形态时不产生表格形态告警", () => {
    const dir = makeTmp("fxts-tk-conv-table-ok-")
    const cwd = makeTmp("fxts-tk-conv-table-ok-cwd-")
    mkdirSync(join(dir, "active"), { recursive: true })
    mkdirSync(join(dir, "conventions"), { recursive: true })
    writeFileSync(join(dir, "conventions", "index.md"), V2_INDEX, "utf8")
    writeFileSync(join(dir, "conventions", "history.md"), `${HISTORY_TITLE}\n`, "utf8")

    const warns = warnTexts(dir, cwd)
    expect(warns.filter((m) => m.includes("列对齐填充"))).toEqual([])
    rmSync(dir, { recursive: true, force: true })
    rmSync(cwd, { recursive: true, force: true })
  })
})

describe("演进记录首列告警", () => {
  // 演进记录假现场：表头 + 分隔行 + 数据行
  const makeHistory = (rows: string): string =>
    `${HISTORY_TITLE}\n\n${HISTORY_TABLE_HEADER}\n| --- | --- | --- |\n${rows}\n`
  // 建 v3 载体现场（索引表首列为稳定 ID）
  const makeV3 = (dir: string): void => {
    mkdirSync(join(dir, "conventions"), { recursive: true })
    writeFileSync(join(dir, "conventions", "index.md"), V2_INDEX, "utf8")
  }

  it("v3 载体首列为规则名而非稳定 ID 时告警，内联行号且只报不改", () => {
    const dir = makeTmp("fxts-tk-conv-hid-")
    const cwd = makeTmp("fxts-tk-conv-hid-cwd-")
    mkdirSync(join(dir, "active"), { recursive: true })
    makeV3(dir)
    writeFileSync(join(dir, "conventions", "history.md"), makeHistory("| 四级时间源 | 当场打点优先 | 建档评估 |\n"), "utf8")

    const issues = validateTasks(dir, cwd).issues.filter((i) => i.level === "warn" && i.message.includes("行首列不是稳定 ID"))
    expect(issues).toHaveLength(1)
    expect(issues[0]!.file).toBe("conventions/history.md")
    expect(issues[0]!.line).toBe(5)
    rmSync(dir, { recursive: true, force: true })
    rmSync(cwd, { recursive: true, force: true })
  })

  it("v3 载体首列均为行内代码包裹的稳定 ID 时不告警", () => {
    const dir = makeTmp("fxts-tk-conv-hid-ok-")
    const cwd = makeTmp("fxts-tk-conv-hid-ok-cwd-")
    mkdirSync(join(dir, "active"), { recursive: true })
    makeV3(dir)
    writeFileSync(join(dir, "conventions", "history.md"), makeHistory(`| \`${idOf(1)}\` | 当场打点优先 | 建档评估 |\n`), "utf8")

    const warns = warnTexts(dir, cwd)
    expect(warns.filter((m) => m.includes("行首列不是稳定 ID"))).toEqual([])
    rmSync(dir, { recursive: true, force: true })
    rmSync(cwd, { recursive: true, force: true })
  })

  it("v3 载体首列为补零 ID 时告警并给出去补零写法", () => {
    const dir = makeTmp("fxts-tk-conv-hid-pad-")
    const cwd = makeTmp("fxts-tk-conv-hid-pad-cwd-")
    mkdirSync(join(dir, "active"), { recursive: true })
    makeV3(dir)
    writeFileSync(join(dir, "conventions", "history.md"), makeHistory("| C-001 | 当场打点优先 | 建档评估 |\n"), "utf8")

    const all = validateTasks(dir, cwd).issues.filter((i) => i.level === "warn")
    const padded = all.filter((i) => i.message.includes("补零"))
    expect(padded).toHaveLength(1)
    expect(padded[0]!.message).toContain("应写作 C-1")
    expect(padded[0]!.line).toBe(5)
    // 补零行不再混入「首列不是稳定 ID」的告警
    expect(all.filter((i) => i.message.includes("行首列不是稳定 ID"))).toEqual([])
    rmSync(dir, { recursive: true, force: true })
    rmSync(cwd, { recursive: true, force: true })
  })
})

describe("演进记录措辞告警", () => {
  // 演进记录假现场：表头 + 分隔行 + 数据行
  const makeHistory = (rows: string): string =>
    `${HISTORY_TITLE}\n\n${HISTORY_TABLE_HEADER}\n| --- | --- | --- |\n${rows}\n`
  // 建 v3 载体现场（索引表首列为稳定 ID）
  const makeV3 = (dir: string): void => {
    mkdirSync(join(dir, "conventions"), { recursive: true })
    writeFileSync(join(dir, "conventions", "index.md"), V2_INDEX, "utf8")
  }

  it("「修订内容」列含自指套话或重复索引列的条文去向时告警，内联行号与「另有 N 处」", () => {
    const dir = makeTmp("fxts-tk-conv-hword-")
    const cwd = makeTmp("fxts-tk-conv-hword-cwd-")
    mkdirSync(join(dir, "active"), { recursive: true })
    makeV3(dir)
    const rows =
      `| \`${idOf(1)}\` | （本次起入表）新立条目：当场打点优先 | 建档评估 |\n` + `| \`${idOf(2)}\` | 乙；条文全文落 \`common.md\` | 建档评估 |\n`
    writeFileSync(join(dir, "conventions", "history.md"), makeHistory(rows), "utf8")

    const issues = validateTasks(dir, cwd).issues.filter((i) => i.level === "warn" && i.message.includes("「修订内容」列含禁用语料"))
    expect(issues).toHaveLength(1)
    expect(issues[0]!.file).toBe("conventions/history.md")
    expect(issues[0]!.line).toBe(5)
    expect(issues[0]!.message).toContain("另有 1 处")
    rmSync(dir, { recursive: true, force: true })
    rmSync(cwd, { recursive: true, force: true })
  })

  it("「修订内容」列为归一词形时不告警", () => {
    const dir = makeTmp("fxts-tk-conv-hword-ok-")
    const cwd = makeTmp("fxts-tk-conv-hword-ok-cwd-")
    mkdirSync(join(dir, "active"), { recursive: true })
    makeV3(dir)
    const rows =
      `| \`${idOf(1)}\` | 当场打点优先 | 建档评估 |\n` + `| \`${idOf(2)}\` | （原名「增量判别」）「甲」→「乙」 | 建档评估 |\n`
    writeFileSync(join(dir, "conventions", "history.md"), makeHistory(rows), "utf8")

    const warns = warnTexts(dir, cwd)
    expect(warns.filter((m) => m.includes("「修订内容」列含禁用语料"))).toEqual([])
    rmSync(dir, { recursive: true, force: true })
    rmSync(cwd, { recursive: true, force: true })
  })
})

describe("索引单元格形态告警", () => {
  // 建 v3 载体现场：索引表数据行由用例给入
  const build = (dir: string, rows: string, extra: Record<string, string> = {}): void => {
    mkdirSync(join(dir, "active"), { recursive: true })
    mkdirSync(join(dir, "conventions"), { recursive: true })
    const index = `${CARRIER_MARKER}
# 项目协作规范索引

## 二、索引

${INDEX_TABLE_LINES}
${rows}
`
    writeFileSync(join(dir, "conventions", "index.md"), index, "utf8")
    writeFileSync(join(dir, "conventions", "history.md"), `${HISTORY_TITLE}\n`, "utf8")
    for (const [name, content] of Object.entries(extra)) writeFileSync(join(dir, "conventions", name), content, "utf8")
  }

  it("单一事实源写成反引号分册名或裸文件名时告警并指向 conventions format", () => {
    const dir = makeTmp("fxts-tk-conv-cell-source-")
    const cwd = makeTmp("fxts-tk-conv-cell-source-cwd-")
    build(dir, ["| C-1 | 四级时间源 | 建档时：当场打点优先 | common | `common.md` |", "| C-2 | 路径书写 | 写路径时：仓库根相对路径 | common | AGENTS.md 质量门 2 |"].join("\n"), {
      "common.md": "# 通用规范\n",
    })

    const warns = warnTexts(dir, cwd)
    const hits = warns.filter((m) => m.includes("单一事实源") && m.includes("相对链接"))
    expect(hits).toHaveLength(1)
    expect(hits[0]).toContain("另有 1 处")
    expect(hits[0]).toContain("toolkit convention format")
    rmSync(dir, { recursive: true, force: true })
    rmSync(cwd, { recursive: true, force: true })
  })

  it("归属列含反引号或链接时告警", () => {
    const dir = makeTmp("fxts-tk-conv-cell-owner-")
    const cwd = makeTmp("fxts-tk-conv-cell-owner-cwd-")
    build(dir, "| C-1 | 四级时间源 | 建档时：当场打点优先 | `common` | [common.md](./common.md) |")

    const warns = warnTexts(dir, cwd)
    const hits = warns.filter((m) => m.includes("归属") && m.includes("只填裸值"))
    expect(hits).toHaveLength(1)
    rmSync(dir, { recursive: true, force: true })
    rmSync(cwd, { recursive: true, force: true })
  })

  it("当前语义缺全角冒号时告警，且合规行不产生单元格形态告警", () => {
    const dir = makeTmp("fxts-tk-conv-cell-colon-")
    const cwd = makeTmp("fxts-tk-conv-cell-colon-cwd-")
    build(dir, "| C-1 | 四级时间源 | 当场打点优先 | common | [common.md](./common.md) |")

    const warns = warnTexts(dir, cwd)
    expect(warns.filter((m) => m.includes("全角冒号"))).toHaveLength(1)

    // 补上冒号后该类告警消失
    build(dir, "| C-1 | 四级时间源 | 建档时：当场打点优先 | common | [common.md](./common.md) |")
    const after = warnTexts(dir, cwd)
    expect(after.filter((m) => m.includes("全角冒号"))).toEqual([])
    rmSync(dir, { recursive: true, force: true })
    rmSync(cwd, { recursive: true, force: true })
  })

  it("当前语义写成纯采用式指针时告警，路由句不告警", () => {
    const dir = makeTmp("fxts-tk-conv-cell-pointer-")
    const cwd = makeTmp("fxts-tk-conv-cell-pointer-cwd-")
    build(dir, "| C-1 | 四级时间源 | 本仓口径：采用概念「单一真源」 | common | [common.md](./common.md) |")

    const warns = warnTexts(dir, cwd)
    expect(warns.filter((m) => m.includes("纯指针"))).toHaveLength(1)

    build(dir, "| C-1 | 四级时间源 | 建档时：当场打点优先；细则见技能 fxri-demo | common | [common.md](./common.md) |")
    expect(warnTexts(dir, cwd).filter((m) => m.includes("纯指针"))).toEqual([])
    rmSync(dir, { recursive: true, force: true })
    rmSync(cwd, { recursive: true, force: true })
  })

  it("归属分册与源列指向不同分册时告警", () => {
    const dir = makeTmp("fxts-tk-conv-cell-owner-src-")
    const cwd = makeTmp("fxts-tk-conv-cell-owner-src-cwd-")
    build(dir, "| C-1 | 四级时间源 | 建档时：当场打点优先 | testing | [common.md](./common.md) |", {
      "common.md": "# 通用规范\n",
      "testing.md": "# 测试规范\n",
    })

    const warns = warnTexts(dir, cwd)
    const hits = warns.filter((m) => m.includes("指向不同分册"))
    expect(hits).toHaveLength(1)
    expect(hits[0]).toContain("testing")
    rmSync(dir, { recursive: true, force: true })
    rmSync(cwd, { recursive: true, force: true })
  })

  it("归属分册与源列链接一致时不告警", () => {
    const dir = makeTmp("fxts-tk-conv-cell-owner-src-ok-")
    const cwd = makeTmp("fxts-tk-conv-cell-owner-src-ok-cwd-")
    build(dir, "| C-1 | 四级时间源 | 建档时：当场打点优先 | testing | [testing.md](./testing.md) |", {
      "testing.md": "# 测试规范\n",
    })

    const warns = warnTexts(dir, cwd)
    expect(warns.filter((m) => m.includes("指向不同分册"))).toEqual([])
    rmSync(dir, { recursive: true, force: true })
    rmSync(cwd, { recursive: true, force: true })
  })
})

// 运行时产物忽略体检：产物存在才告警、多组聚合一条、已跟踪单独给 git rm --cached、否定与不适用场景不打扰
describe("运行时产物忽略告警", () => {
  // 真 git 假现场：仓库内含空任务区，产物落在 cwd 下的 .toolkit
  const makeRepo = (prefix: string): string => {
    const repo = makeTmp(prefix)
    mkdirSync(join(repo, ".tasks", "active"), { recursive: true })
    execSync("git init -q", { cwd: repo })
    return repo
  }
  const runtimeWarns = (repo: string) => warnTexts(join(repo, ".tasks"), repo).filter((m) => m.includes("运行时产物忽略不完整"))

  it("产物已存在但未被忽略时告警并指向 task init", { timeout: 15000 }, () => {
    const repo = makeRepo("fxts-tk-conv-runtime-")
    mkdirSync(join(repo, ".toolkit", "trash"), { recursive: true })
    writeFileSync(join(repo, ".toolkit", "trash", "manifest.json"), "{}\n", "utf8")

    const warns = runtimeWarns(repo)
    expect(warns).toHaveLength(1)
    expect(warns[0]).toContain(".toolkit/trash/")
    expect(warns[0]).toContain("toolkit task init")
    rmSync(repo, { recursive: true, force: true })
  })

  it("忽略片段已覆盖时不告警", { timeout: 15000 }, () => {
    const repo = makeRepo("fxts-tk-conv-runtime-ok-")
    mkdirSync(join(repo, ".toolkit", "trash"), { recursive: true })
    writeFileSync(join(repo, ".toolkit", "trash", "manifest.json"), "{}\n", "utf8")
    writeFileSync(join(repo, ".gitignore"), ".toolkit/trash/\n", "utf8")

    expect(runtimeWarns(repo)).toEqual([])
    rmSync(repo, { recursive: true, force: true })
  })

  it("产物已被 git 跟踪时提示 git rm --cached，锚点指向被跟踪文件", { timeout: 15000 }, () => {
    const repo = makeRepo("fxts-tk-conv-runtime-tracked-")
    mkdirSync(join(repo, ".toolkit", "trash"), { recursive: true })
    writeFileSync(join(repo, ".toolkit", "trash", "manifest.json"), "{}\n", "utf8")
    execSync("git add -f .toolkit/trash/manifest.json", { cwd: repo })

    const issues = validateTasks(join(repo, ".tasks"), repo).issues.filter((i) => i.message.includes("运行时产物忽略不完整"))
    expect(issues).toHaveLength(1)
    expect(issues[0]!.file).toBe(".toolkit/trash/manifest.json")
    expect(issues[0]!.message).toContain("git rm --cached")
    rmSync(repo, { recursive: true, force: true })
  })

  it("配置文件备份存在但未忽略时同样告警", { timeout: 15000 }, () => {
    const repo = makeRepo("fxts-tk-conv-runtime-cfgbak-")
    writeFileSync(join(repo, ".toolkitrc.json.bak"), "{}\n", "utf8")

    const warns = runtimeWarns(repo)
    expect(warns).toHaveLength(1)
    expect(warns[0]).toContain(".toolkitrc.*.bak")
    rmSync(repo, { recursive: true, force: true })
  })

  it("任务目录内的 .archive.lock 不纳入体检", { timeout: 15000 }, () => {
    const repo = makeRepo("fxts-tk-conv-runtime-lock-")
    writeFileSync(join(repo, ".tasks", ".archive.lock"), "{}\n", "utf8")

    expect(runtimeWarns(repo)).toEqual([])
    rmSync(repo, { recursive: true, force: true })
  })

  it("子目录调用时按项目根体检运行时产物", { timeout: 15000 }, () => {
    const repo = makeRepo("fxts-tk-conv-runtime-sub-")
    const sub = join(repo, "packages", "app")
    mkdirSync(sub, { recursive: true })
    mkdirSync(join(repo, ".toolkit", "trash"), { recursive: true })
    writeFileSync(join(repo, ".toolkit", "trash", "manifest.json"), "{}\n", "utf8")

    const warns = warnTexts(join(repo, ".tasks"), sub).filter((m) => m.includes("运行时产物忽略不完整"))
    expect(warns).toHaveLength(1)
    expect(warns[0]).toContain(".toolkit/trash/")
    rmSync(repo, { recursive: true, force: true })
  })

  it("非 git 仓库时不告警", () => {
    const repo = makeTmp("fxts-tk-conv-runtime-nogit-")
    mkdirSync(join(repo, ".tasks", "active"), { recursive: true })
    mkdirSync(join(repo, ".toolkit", "trash"), { recursive: true })
    writeFileSync(join(repo, ".toolkit", "trash", "manifest.json"), "{}\n", "utf8")

    expect(runtimeWarns(repo)).toEqual([])
    rmSync(repo, { recursive: true, force: true })
  })

  it("用户显式否定时不告警", { timeout: 15000 }, () => {
    const repo = makeRepo("fxts-tk-conv-runtime-neg-")
    mkdirSync(join(repo, ".toolkit", "trash"), { recursive: true })
    writeFileSync(join(repo, ".toolkit", "trash", "manifest.json"), "{}\n", "utf8")
    writeFileSync(join(repo, ".gitignore"), ".toolkit/\n!.toolkit/trash/\n", "utf8")

    expect(runtimeWarns(repo)).toEqual([])
    rmSync(repo, { recursive: true, force: true })
  })
})

// 项目产物卫生：分裂产物与嵌套仓库各一条软告警，只报不改
describe("项目产物卫生告警", () => {
  const makeRepo = (prefix: string): string => {
    const repo = makeTmp(prefix)
    mkdirSync(join(repo, ".tasks", "active"), { recursive: true })
    execSync("git init -q", { cwd: repo })
    return repo
  }

  it("子目录另有任务区时提示分裂产物", { timeout: 15000 }, () => {
    const repo = makeRepo("fxts-tk-conv-split-")
    const sub = join(repo, "packages", "app")
    mkdirSync(join(sub, ".tasks", "active"), { recursive: true })

    const warns = warnTexts(join(repo, ".tasks"), sub).filter((m) => m.includes("疑似分裂的项目产物"))
    expect(warns).toHaveLength(1)
    expect(warns[0]).toContain("--project")
    rmSync(repo, { recursive: true, force: true })
  })

  it("从链接别名执行时不误报分裂产物", { timeout: 20000 }, () => {
    // 不用 git：marker 分支原样返回别名书写形态，本机才能复现 CI 上「短名 / 长名」两种形态
    const repo = makeTmp("fxts-tk-conv-alias-")
    mkdirSync(join(repo, ".tasks", "active"), { recursive: true })
    writeFileSync(join(repo, ".toolkitrc.json"), "{}")
    const alias = join(tempDir("fxts-tk-conv-link-"), "link")
    symlinkSync(repo, alias, process.platform === "win32" ? "junction" : "dir")

    // 当前目录按别名归一、项目根按真实形态归一，两侧一致才不告警
    const warns = warnTexts(join(repo, ".tasks"), alias).filter((m) => m.includes("疑似分裂的项目产物"))
    expect(warns).toEqual([])
    rmSync(alias, { recursive: true, force: true })
    rmSync(repo, { recursive: true, force: true })
  })

  it("项目内含项目默认不告警，父仓跟踪子仓文件时才提示嵌套仓库", { timeout: 20000 }, () => {
    const repo = makeRepo("fxts-tk-conv-nested-")
    const child = join(repo, "lib")
    mkdirSync(child, { recursive: true })
    writeFileSync(join(child, "a.txt"), "1\n")
    // 父仓库先把文件纳入索引，再在子目录 init：这才是「同一批文件被两个仓库纳管」
    execSync("git add lib/a.txt", { cwd: repo })
    execSync("git init -q", { cwd: child })

    const warns = warnTexts(join(repo, ".tasks"), repo).filter((m) => m.includes("嵌套仓库"))
    expect(warns).toHaveLength(1)
    expect(warns[0]).toContain("lib")
    rmSync(repo, { recursive: true, force: true })
  })

  it("子目录是独立仓库但父仓未跟踪其文件时不告警", { timeout: 20000 }, () => {
    const repo = makeRepo("fxts-tk-conv-nested-ok-")
    const child = join(repo, "lib")
    mkdirSync(child, { recursive: true })
    execSync("git init -q", { cwd: child })

    const warns = warnTexts(join(repo, ".tasks"), repo).filter((m) => m.includes("嵌套仓库"))
    expect(warns).toHaveLength(0)
    rmSync(repo, { recursive: true, force: true })
  })

  it("合规现场不产生卫生告警", { timeout: 15000 }, () => {
    const repo = makeRepo("fxts-tk-conv-hygiene-ok-")
    mkdirSync(join(repo, "packages", "app"), { recursive: true })

    const warns = warnTexts(join(repo, ".tasks"), repo)
    expect(warns.filter((m) => m.includes("疑似分裂的项目产物") || m.includes("嵌套仓库"))).toEqual([])
    rmSync(repo, { recursive: true, force: true })
  })
})

// 索引完整性：归属悬空等检查与 convention status 共用，任务体检同样可见
describe("索引完整性告警", () => {
  it("归属不在端清单且无同名分册时提示", () => {
    const dir = makeTmp("fxts-tk-conv-owner-")
    const cwd = makeTmp("fxts-tk-conv-owner-cwd-")
    mkdirSync(join(dir, "active"), { recursive: true })
    mkdirSync(join(dir, "conventions"), { recursive: true })
    writeFileSync(join(dir, "conventions", "history.md"), `${HISTORY_TITLE}\n`, "utf8")
    const index = `${CARRIER_MARKER}\n# 项目协作规范索引\n\n## 一、端清单\n\n| 端名 | 说明 |\n| --- | --- |\n\n## 二、索引\n\n${INDEX_TABLE_LINES}\n| ${idOf(1)} | 甲 | 写规则时：一句话要求 | web | [common.md](./common.md) |\n`
    writeFileSync(join(dir, "conventions", "index.md"), index, "utf8")

    const warns = warnTexts(dir, cwd)
    expect(warns.filter((m) => m.includes("的归属「web」"))).toHaveLength(1)

    rmSync(dir, { recursive: true, force: true })
    rmSync(cwd, { recursive: true, force: true })
  })
})
describe("索引语义长度告警", () => {
  const carrier = (semantic: string) =>
    `${CARRIER_MARKER}\n# 项目协作规范索引\n\n## 二、索引\n\n${INDEX_TABLE_LINES}\n| ${idOf(1)} | 甲 | ${semantic} | common | [common.md](./common.md) |\n`

  it("超 120 字符时告警，改到限内后消失", () => {
    const dir = makeTmp("fxts-tk-conv-semantic-")
    const cwd = makeTmp("fxts-tk-conv-semantic-cwd-")
    mkdirSync(join(dir, "active"), { recursive: true })
    mkdirSync(join(dir, "conventions"), { recursive: true })
    writeFileSync(join(dir, "conventions", "history.md"), `${HISTORY_TITLE}\n`, "utf8")

    writeFileSync(join(dir, "conventions", "index.md"), carrier(`写规则时：${"说明".repeat(80)}`), "utf8")
    const over = warnTexts(dir, cwd).filter((m) => m.includes("字符（上限"))
    expect(over).toHaveLength(1)
    expect(over[0]).toContain("C-1")

    writeFileSync(join(dir, "conventions", "index.md"), carrier("写规则时：一句话要求"), "utf8")
    expect(warnTexts(dir, cwd).filter((m) => m.includes("字符（上限"))).toEqual([])

    rmSync(dir, { recursive: true, force: true })
    rmSync(cwd, { recursive: true, force: true })
  })
})
