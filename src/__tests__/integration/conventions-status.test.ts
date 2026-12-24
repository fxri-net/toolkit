// 项目公约完整性 / 形态 / 任务体检判据单测：collectIndexFindings、findSemanticOverLimit、detectShapeDefects、validateConventions
import { describe, it, expect, afterAll } from "vitest"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { collectIndexFindings, findSemanticOverLimit, resolveCarrierRoot, SEMANTIC_MAX_CHARS } from "../../charter/status"
import { detectShapeDefects } from "../../charter/shape"
import {
  CHARTER_DIR,
  CHARTER_MARKER,
  HISTORY_FILE,
  HISTORY_TABLE_HEADER,
  HISTORY_TITLE,
  INDEX_COLUMNS,
  INDEX_FILE,
  INDEX_TITLE,
  RETIRED_FILE,
  RETIRED_TABLE_HEADER,
  RETIRED_TITLE,
  readCarrier,
} from "../../charter/format"
import { validateConventions, validateHistoryIdColumn, validateIndexIntegrity, validateIndexSemantics } from "../../task/validate-conventions"
import { tempDir } from "../helpers"

const dirs: string[] = []
function makeRoot(prefix: string): string {
  const dir = tempDir(prefix)
  dirs.push(dir)
  return dir
}

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

// 写公约文件：root 下 .toolkit/charter/<name>
function writeCharter(root: string, name: string, content: string): string {
  const dir = join(root, CHARTER_DIR)
  mkdirSync(dir, { recursive: true })
  const file = join(dir, name)
  writeFileSync(file, content, "utf8")
  return file
}

// 默认索引骨架 + 指定表格行（含端清单，便于归属校验）
function indexDoc(rows: string[], header = INDEX_COLUMNS): string {
  return [
    CHARTER_MARKER,
    INDEX_TITLE,
    "",
    "## 一、端清单",
    "",
    "| 端名 | 说明 |",
    "| --- | --- |",
    "",
    "## 二、索引",
    "",
    `| ${header.join(" | ")} |`,
    `| ${header.map(() => "---").join(" | ")} |`,
    ...rows,
    "",
  ].join("\n")
}

// 演进记录骨架 + 指定行
function historyDoc(rows: string[]): string {
  return [HISTORY_TITLE, "", HISTORY_TABLE_HEADER, "| --- | --- | --- |", ...rows, ""].join("\n")
}

// 建立一个最小当前形态公约：index + history + 指定分册内容
function makeCharter(root: string, options: { rows?: string[]; history?: string[]; volumes?: Record<string, string> } = {}): void {
  writeCharter(root, INDEX_FILE, indexDoc(options.rows ?? ["| C-1 | 示例 | 做示例时：写清条件 | common | [common.md](./common.md) |"]))
  writeCharter(root, HISTORY_FILE, historyDoc(options.history ?? ["| `C-1` | 初版 | 任务甲 |"]))
  for (const [name, content] of Object.entries(options.volumes ?? { "common.md": "# 通用规范\n\n## C-1. 示例\n" })) {
    writeCharter(root, name, content)
  }
}

describe("readCarrier 形态判定", () => {
  it("项目根下 .toolkit/charter/ 的当前形态识别为 current", () => {
    const root = makeRoot("fxts-tk-charter-form-")
    makeCharter(root)
    const state = readCarrier(root)
    expect(state.hasIndex).toBe(true)
    expect(state.form).toBe("current")
    expect(state.markerVersion).toBe("1.0")
    expect(state.entries).toHaveLength(1)
  })

  it("带标记但缺 history.md 判为 abnormal", () => {
    const root = makeRoot("fxts-tk-charter-abn-")
    writeCharter(root, INDEX_FILE, indexDoc(["| C-1 | 示例 | 做示例时：写清条件 | common | [common.md](./common.md) |"]))
    expect(readCarrier(root).form).toBe("abnormal")
  })

  it("无标记无 history 且首列非 ID 判为 legacy", () => {
    const root = makeRoot("fxts-tk-charter-legacy-")
    writeCharter(root, INDEX_FILE, ["# 索引", "", "| # | 规则 | 当前语义 |", "| --- | --- | --- |", "| 1 | 示例 | 说明 |", ""].join("\n"))
    expect(readCarrier(root).form).toBe("legacy")
  })
})

describe("collectIndexFindings 索引完整性", () => {
  it("合法公约无完整性问题", () => {
    const root = makeRoot("fxts-tk-charter-ok-")
    makeCharter(root)
    const findings = collectIndexFindings(readCarrier(root))
    expect(findings.integrity).toEqual([])
  })

  it("补零 ID / 重复 ID / 归属悬空 / 分册孤立 / 退休表重复 ID / 断链逐项告警", () => {
    const root = makeRoot("fxts-tk-charter-bad-")
    writeCharter(
      root,
      INDEX_FILE,
      indexDoc([
        "| `C-01` | 甲 | 做甲时：条件 | common | [missing.md](./missing.md) |",
        "| C-2 | 乙 | 做乙时：条件 | unknown | [common.md](./common.md) |",
        "| C-2 | 丙 | 做丙时：条件 | common | [common.md](./common.md) |",
      ]),
    )
    writeCharter(root, HISTORY_FILE, historyDoc(["| `C-1` | 初版 | 任务甲 |"]))
    writeCharter(root, "common.md", "# 通用\n\n## C-9. 孤立小节\n")
    writeCharter(root, RETIRED_FILE, [RETIRED_TITLE, "", RETIRED_TABLE_HEADER, "| --- | --- | --- | --- | --- | --- | --- |", "| C-2 | 旧条 | 语义 | common | — | — | — |", ""].join("\n"))
    const messages = collectIndexFindings(readCarrier(root)).integrity.map((item) => item.message).join("\n")
    expect(messages).toContain("补零写法")
    expect(messages).toContain("重复 ID C-2")
    expect(messages).toContain("归属「unknown」不在端清单")
    expect(messages).toContain("分册 common.md 的小节 C-9")
    expect(messages).toContain("同时存在于索引表与 retired.md")
    expect(messages).toContain("链接目标不存在")
  })

  it("组合来源中的链接文字、锚点、URL、反引号与裸路径按各自目标判活", () => {
    const root = makeRoot("fxts-tk-charter-source-ok-")
    writeFileSync(join(root, "AGENTS.md"), "# 规则\n")
    writeFileSync(join(root, "config.yml"), "key: value\n")
    mkdirSync(join(root, "tools"), { recursive: true })
    writeFileSync(join(root, "tools", "check.mjs"), "export {}")
    mkdirSync(join(root, "scripts"), { recursive: true })
    writeFileSync(join(root, "scripts", "run.mjs"), "export {}")
    makeCharter(root, {
      rows: [
        "| C-1 | 示例 | 做示例时：条件 | common | [AGENTS.md](../../AGENTS.md#验收)、[common.md](./common.md#c-1) + config.yml + `tools/check.mjs`、`scripts/*.mjs`、`<组织>/<项目>/config.yml`、https://example.com/docs、#anchor |",
      ],
    })
    const findings = collectIndexFindings(readCarrier(root))
    expect(findings.integrity.filter((item) => item.message.includes("链接目标不存在"))).toEqual([])
  })

  it("链接、裸路径与反引号中的真实缺失来源均告警且同一目标不重复", () => {
    const root = makeRoot("fxts-tk-charter-source-missing-")
    makeCharter(root, {
      rows: [
        "| C-1 | 示例 | 做示例时：条件 | common | [missing.md](./missing.md) + missing.md + absent.yml、<组织>/<项目>/config.yml、`scripts/missing.mjs` + `scripts/missing-cli` + 缺失规范.md、[missing.md](./missing.md) |",
      ],
    })
    const messages = collectIndexFindings(readCarrier(root)).integrity.map((item) => item.message)
    const missing = messages.filter((message) => message.includes("链接目标不存在"))
    expect(missing).toHaveLength(5)
    expect(missing.join("\n")).toContain("missing.md")
    expect(missing.join("\n")).toContain("absent.yml")
    expect(missing.join("\n")).toContain("scripts/missing.mjs")
    expect(missing.join("\n")).toContain("scripts/missing-cli")
    expect(missing.join("\n")).toContain("缺失规范.md")
  })

  it("分册条文未按 ID 升序时告警", () => {
    const root = makeRoot("fxts-tk-charter-volume-order-")
    makeCharter(root, {
      rows: [
        "| C-1 | 甲 | 做甲时：要求 | common | [common.md](./common.md) |",
        "| C-2 | 乙 | 做乙时：要求 | common | [common.md](./common.md) |",
      ],
      history: ["| `C-1` | 初版 | 任务甲 |", "| `C-2` | 初版 | 任务乙 |"],
      volumes: { "common.md": "# 通用规范\n\n## C-2. 乙\n\n乙\n\n## C-1. 甲\n\n甲\n" },
    })
    const messages = collectIndexFindings(readCarrier(root)).integrity.map((item) => item.message).join("\n")
    expect(messages).toContain("分册 common.md 的条文顺序未按 ID 升序")
  })

  it("单一事实源指向分册缺条文标题或仍指向 AGENTS.md 时告警", () => {
    const root = makeRoot("fxts-tk-charter-source-body-")
    writeFileSync(join(root, "AGENTS.md"), "# 规则\n")
    makeCharter(root, {
      rows: [
        "| C-1 | 示例 | 做示例时：条件 | common | [common.md](./common.md) |",
        "| C-2 | 旧条 | 做旧条时：条件 | common | [AGENTS.md](../../AGENTS.md) |",
        "| C-3 | 缺标题 | 做缺标题时：条件 | common | [common.md](./common.md) |",
      ],
      volumes: { "common.md": "# 通用规范\n\n## C-1. 示例\n" },
    })
    const messages = collectIndexFindings(readCarrier(root)).integrity.map((item) => item.message).join("\n")
    expect(messages).toContain("条目 C-3 的「单一事实源」指向 .toolkit/charter/common.md，但分册缺少对应条文标题")
    expect(messages).toContain("条目 C-2 的「单一事实源」仍指向 AGENTS.md")
    expect(messages).not.toContain("条目 C-1 的「单一事实源」")
  })

  it("当前语义超长条目触发 findSemanticOverLimit", () => {
    const root = makeRoot("fxts-tk-charter-limit-")
    const long = "做某事时：" + "很长的要求".repeat(Math.ceil(SEMANTIC_MAX_CHARS / 5) + 1)
    makeCharter(root, { rows: [`| C-1 | 示例 | ${long} | common | [common.md](./common.md) |`] })
    const hits = findSemanticOverLimit(readCarrier(root))
    expect(hits).toHaveLength(1)
    expect(hits[0]!.id).toBe("C-1")
  })
})

describe("detectShapeDefects 表形态偏离", () => {
  it("表头列数脱节、分册残留来源、history 禁用语料、裸路径、缺全角冒号、重复本行 ID", () => {
    const root = makeRoot("fxts-tk-charter-shape-")
    writeCharter(
      root,
      INDEX_FILE,
      [
        CHARTER_MARKER,
        INDEX_TITLE,
        "",
        "| ID | 规则 | 当前语义 | 归属 | 单一事实源 |",
        "| --- | --- | --- | --- | --- |",
        "| C-1 | 示例 | 做示例时缺冒号 | common | common.md |",
        "| C-2 | 示例2 | 做二时：条件 | common | C-2 common.md |",
        "",
        "| a | b |",
        "| --- |",
      ].join("\n"),
    )
    writeCharter(root, HISTORY_FILE, historyDoc(["| `C-1` | 新立条目：说明 | 任务甲 |"]))
    writeCharter(root, "common.md", "# 通用\n\n- **确立来源**：任务甲\n")
    const messages = detectShapeDefects(readCarrier(root)).map((defect) => defect.message).join("\n")
    expect(messages).toContain("列数不一致")
    expect(messages).toContain("残留「确立来源」子项")
    expect(messages).toContain("含禁用语料")
    expect(messages).toContain("写成了裸路径")
    expect(messages).toContain("缺全角冒号")
    expect(messages).toContain("重复本行 ID")
  })

  it("索引表列集合偏离时给出规范列集合提示", () => {
    const root = makeRoot("fxts-tk-charter-shape-cols-")
    writeCharter(
      root,
      INDEX_FILE,
      [
        CHARTER_MARKER,
        INDEX_TITLE,
        "",
        "| ID | 规则 | 当前语义 | 归属 |",
        "| --- | --- | --- | --- |",
        "| C-1 | 示例 | 做示例时：条件 | common |",
      ].join("\n"),
    )
    writeCharter(root, HISTORY_FILE, historyDoc(["| `C-1` | 初版 | 任务甲 |"]))
    const messages = detectShapeDefects(readCarrier(root)).map((defect) => defect.message).join("\n")
    expect(messages).toContain("索引表列集合偏离")
  })

  it("合法当前形态无偏离", () => {
    const root = makeRoot("fxts-tk-charter-shape-ok-")
    makeCharter(root)
    expect(detectShapeDefects(readCarrier(root))).toEqual([])
  })

  it("索引表之后有其他章节时给出删除提示", () => {
    const root = makeRoot("fxts-tk-charter-legacy-section-")
    makeCharter(root)
    writeCharter(
      root,
      INDEX_FILE,
      `${indexDoc(["| C-1 | 示例 | 做示例时：写清条件 | common | [common.md](./common.md) |"])}\n## 三、用法说明\n\n- **读写与维护**：见 skills/fxri-plan-task/references/charter-spec.md\n`,
    )
    const messages = detectShapeDefects(readCarrier(root)).map((defect) => defect.message).join("\n")
    expect(messages).toContain("索引表之后不应再有其他章节")
    expect(messages).toContain("请确认后删除")
  })
})

describe("validateConventions 任务体检", () => {
  it("合法公约无公约相关告警", () => {
    const root = makeRoot("fxts-tk-charter-valid-")
    makeCharter(root)
    const issues = validateConventions(join(root, ".tasks"), root)
    expect(issues.filter((issue) => issue.file.includes(".toolkit/charter"))).toEqual([])
  })

  it("任务体检对索引表之后的其他章节软告警", () => {
    const root = makeRoot("fxts-tk-charter-legacy-section-task-")
    makeCharter(root)
    writeCharter(
      root,
      INDEX_FILE,
      `${indexDoc(["| C-1 | 示例 | 做示例时：写清条件 | common | [common.md](./common.md) |"])}\n## 三、用法说明\n\n- 读写判定见技能\n`,
    )
    const issues = validateConventions(join(root, ".tasks"), root)
    expect(issues.some((issue) => issue.level === "warn" && issue.message.includes("索引表之后不应再有其他章节"))).toBe(true)
  })

  it("旧存储载体残留提示迁移到 .toolkit/charter", () => {
    const root = makeRoot("fxts-tk-charter-old-")
    mkdirSync(join(root, ".tasks", "conventions"), { recursive: true })
    writeFileSync(join(root, ".tasks", "conventions", INDEX_FILE), "# 旧载体\n", "utf8")
    const issues = validateConventions(join(root, ".tasks"), root)
    expect(issues.some((issue) => issue.message.includes("toolkit charter upgrade"))).toBe(true)
  })

  it("公约目录缺 index.md 时报错提示补齐", () => {
    const root = makeRoot("fxts-tk-charter-noindex-")
    mkdirSync(join(root, CHARTER_DIR), { recursive: true })
    const issues = validateConventions(join(root, ".tasks"), root)
    expect(issues.some((issue) => issue.message.includes("缺 index.md"))).toBe(true)
  })

  it("形态异常时给出人工确认提示", () => {
    const root = makeRoot("fxts-tk-charter-abnormal-")
    writeCharter(root, INDEX_FILE, CHARTER_MARKER + "\n# 标题\n")
    const issues = validateConventions(join(root, ".tasks"), root)
    expect(issues.some((issue) => issue.message.includes("形态异常"))).toBe(true)
  })

  it("语义超长 / 完整性问题 / history 首列非 ID 均进入体检告警", () => {
    const root = makeRoot("fxts-tk-charter-issues-")
    const long = "写规则时：" + "细则".repeat(SEMANTIC_MAX_CHARS)
    makeCharter(root, {
      rows: [`| C-1 | 示例 | ${long} | common | [common.md](./common.md) |`],
      history: ["| 规则名 | 初版 | 任务甲 |"],
    })
    expect(validateIndexSemantics(root).some((issue) => issue.message.includes("字符"))).toBe(true)
    expect(validateIndexIntegrity(root)).toEqual([])
    expect(validateHistoryIdColumn(join(root, ".tasks"), root).some((issue) => issue.message.includes("不是稳定 ID"))).toBe(true)
  })
})

describe("resolveCarrierRoot", () => {
  it("指定项目根直接返回，无标志目录回落父目录", () => {
    const root = makeRoot("fxts-tk-carrier-root-")
    expect(resolveCarrierRoot(join(root, ".tasks"), root)).toBe(root)
  })
})
