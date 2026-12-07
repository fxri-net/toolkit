// 规范载体只读体检单测：未初始化提前返回、形态 / 索引 / 入口层三块体检与常态结论
// 期望值直接取真实实现导出的常量（idOf / CARRIER_MARKER / CARRIER_VERSION / ENTRY_VERSION 等），不在测试内重写派生逻辑
import { describe, it, expect, afterAll } from "vitest"
import { execSync } from "node:child_process"
import { mkdirSync, writeFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { conventionsStatus, resolveCarrierRoot, SEMANTIC_MAX_CHARS } from "../conventions/status"
import {
  CARRIER_MARKER,
  CARRIER_VERSION,
  ENTRY_VERSION,
  HISTORY_TABLE_HEADER,
  HISTORY_FILE,
  HISTORY_TITLE,
  ID_HEADER,
  INDEX_ANCHOR_HEADER,
  INDEX_FILE,
  INDEX_TABLE_LINES,
  INDEX_TITLE,
  RETIRED_ANCHOR_HEADER,
  RETIRED_FILE,
  RETIRED_SKELETON,
  RETIRED_TABLE_HEADER,
  RETIRED_TITLE,
  SOURCE_HEADER,
  idOf,
} from "../conventions/format"
import { buildEntryShell, ENTRY_SHELL_NAME, SKILL_ENTRY } from "../conventions/entry"
import { tempDir } from "./helpers"

// 各用例独立建临时目录，结束后统一清理
const dirs: string[] = []
function makeDir(prefix: string): string {
  const dir = tempDir(prefix)
  dirs.push(dir)
  return dir
}

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

// v1 载体假现场：首行无标记、索引表首列为序号、无 history.md
const V1_INDEX = `# 项目协作规范索引

## 一、端清单

| 端名 | 说明 |
| --- | --- |

## 二、索引

| # | 规则 | 当前语义 |
| --- | --- | --- |
| 1 | 四级时间源 | 当场打点优先 |
`

// 当前版本载体假现场：首行标记 + history.md + 索引表首列为稳定 ID；端清单声明 web（供归属体检取端名）
function makeCarrier(root: string, rows: string, options: { history?: boolean; extra?: Record<string, string> } = {}): void {
  const dir = join(root, "conventions")
  mkdirSync(dir, { recursive: true })
  const index = `${CARRIER_MARKER}
${INDEX_TITLE}

## 一、端清单

| 端名 | 说明 |
| --- | --- |
| web | 网页端 |

## 二、索引

${INDEX_TABLE_LINES}
${rows}
`
  writeFileSync(join(dir, "index.md"), index, "utf8")
  if (options.history !== false) writeFileSync(join(dir, "history.md"), `${HISTORY_TITLE}\n`, "utf8")
  // 默认落一份 common.md：索引行普遍链接 ./common.md，缺文件会让源列归一后的链接失去落点
  const extra = { "common.md": "# 公共规范\n", ...options.extra }
  for (const [name, content] of Object.entries(extra)) {
    writeFileSync(join(dir, name), content, "utf8")
  }
}

// 良构单行索引：语义带全角冒号、分册写相对链接、归属取保留值 common（合规形态）
const cleanRows = `| ${idOf(1)} | 四级时间源 | 建档时：当场打点优先 | common | [common.md](./common.md) |`

// 写入项目级入口壳
function writeShell(cwd: string, skillDir: string, content: string): void {
  const dir = join(cwd, skillDir, ENTRY_SHELL_NAME)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, SKILL_ENTRY), content, "utf8")
}

describe("未初始化提前返回", () => {
  it("无载体时报未初始化并指向 toolkit task init，不散成一堆异常项", () => {
    const root = makeDir("fxts-tk-status-none-")
    const cwd = makeDir("fxts-tk-status-none-cwd-")

    const report = conventionsStatus(root, cwd)
    expect(report.initialized).toBe(false)
    expect(report.form).toBe("none")
    expect(report.entries).toBe(0)
    expect(report.shells).toEqual([])
    expect(report.warnings).toBe(0)
    expect(report.items.filter((i) => i.level === "info" && i.message.includes("先执行 toolkit task init"))).toHaveLength(1)
    expect(report.summary).toContain("先执行 toolkit task init")
  })

  it("仅存旧单文件 conventions.md 时指向 conventions-spec 迁移", () => {
    const root = makeDir("fxts-tk-status-legacy-")
    const cwd = makeDir("fxts-tk-status-legacy-cwd-")
    writeFileSync(join(root, "conventions.md"), "# 旧规范\n", "utf8")

    const report = conventionsStatus(root, cwd)
    expect(report.initialized).toBe(false)
    expect(report.warnings).toBe(0)
    expect(report.items.filter((i) => i.message.includes("conventions-spec"))).toHaveLength(1)
  })
})

describe("单一事实源链接体检", () => {
  it("链接目标存在时不报断链", () => {
    const root = makeDir("fxts-tk-status-link-ok-")
    const cwd = makeDir("fxts-tk-status-link-ok-cwd-")
    makeCarrier(root, cleanRows)
    const report = conventionsStatus(root, cwd)
    expect(report.items.some((i) => i.message.includes("链接目标不存在"))).toBe(false)
  })

  it("相对链接目标缺失时报断链", () => {
    const root = makeDir("fxts-tk-status-link-miss-")
    const cwd = makeDir("fxts-tk-status-link-miss-cwd-")
    makeCarrier(root, `| ${idOf(1)} | 四级时间源 | 建档时：当场打点优先 | common | [缺失](./absent.md) |`)
    const report = conventionsStatus(root, cwd)
    expect(report.items.some((i) => i.message.includes("链接目标不存在：./absent.md"))).toBe(true)
  })

  it("带锚点的链接只校验文件本体，外部链接与纯锚点跳过", () => {
    const root = makeDir("fxts-tk-status-link-skip-")
    const cwd = makeDir("fxts-tk-status-link-skip-cwd-")
    makeCarrier(
      root,
      `| ${idOf(1)} | 四级时间源 | 建档时：当场打点优先 | common | [分节](./common.md#分节) [外链](https://example.com) [锚点](#索引) |`,
    )
    const report = conventionsStatus(root, cwd)
    expect(report.items.some((i) => i.message.includes("链接目标不存在"))).toBe(false)
  })
})

describe("载体形态体检", () => {
  it("v1 形态提示可升级，且不做 ID 形态检查", () => {
    const root = makeDir("fxts-tk-status-v1-")
    const cwd = makeDir("fxts-tk-status-v1-cwd-")
    mkdirSync(join(root, "conventions"), { recursive: true })
    writeFileSync(join(root, "conventions", "index.md"), V1_INDEX, "utf8")

    const report = conventionsStatus(root, cwd)
    expect(report.form).toBe("v1")
    expect(report.items.filter((i) => i.scope === "形态" && i.message.includes("v1 形态"))).toHaveLength(1)
    expect(report.items.filter((i) => i.message.includes("toolkit convention upgrade"))).toHaveLength(1)
    // v1 首列为序号，跳过 ID 形态检查
    expect(report.items.some((i) => i.message.includes("不合稳定 ID 形态"))).toBe(false)
  })

  it("标为当前版本却缺 history.md 时判形态异常并交人工确认", () => {
    const root = makeDir("fxts-tk-status-abn1-")
    const cwd = makeDir("fxts-tk-status-abn1-cwd-")
    makeCarrier(root, cleanRows, { history: false })

    const report = conventionsStatus(root, cwd)
    expect(report.form).toBe("abnormal")
    expect(report.items.filter((i) => i.scope === "形态" && i.message.includes("形态异常"))).toHaveLength(1)
    expect(report.items.filter((i) => i.message.includes("请人工确认"))).toHaveLength(1)
  })

  it("有 history.md 但索引表首列仍为序号时同样判形态异常", () => {
    const root = makeDir("fxts-tk-status-abn2-")
    const cwd = makeDir("fxts-tk-status-abn2-cwd-")
    mkdirSync(join(root, "conventions"), { recursive: true })
    writeFileSync(join(root, "conventions", "index.md"), V1_INDEX, "utf8")
    writeFileSync(join(root, "conventions", "history.md"), `${HISTORY_TITLE}\n`, "utf8")

    const report = conventionsStatus(root, cwd)
    expect(report.form).toBe("abnormal")
    expect(report.items.filter((i) => i.scope === "形态" && i.message.includes("形态异常"))).toHaveLength(1)
  })

  it("旧单文件与目录形态并存时提示清理旧文件", () => {
    const root = makeDir("fxts-tk-status-both-")
    const cwd = makeDir("fxts-tk-status-both-cwd-")
    makeCarrier(root, cleanRows)
    writeFileSync(join(root, "conventions.md"), "# 旧规范\n", "utf8")

    const report = conventionsStatus(root, cwd)
    expect(report.form).toBe("v3")
    expect(report.items.filter((i) => i.scope === "形态" && i.message.includes("与目录形态并存"))).toHaveLength(1)
  })
})

describe("索引体检", () => {
  it("首列不合稳定 ID 形态时告警", () => {
    const root = makeDir("fxts-tk-status-idshape-")
    const cwd = makeDir("fxts-tk-status-idshape-cwd-")
    makeCarrier(root, "| X-1 | 四级时间源 | 建档时：当场打点优先 | common | [common.md](./common.md) |")

    const report = conventionsStatus(root, cwd)
    expect(report.form).toBe("v3")
    expect(report.items.filter((i) => i.scope === "索引" && i.message.includes("不合稳定 ID 形态"))).toHaveLength(1)
  })

  it("首列为行内代码包裹的稳定 ID 时不误报形态", () => {
    const root = makeDir("fxts-tk-status-idcode-")
    const cwd = makeDir("fxts-tk-status-idcode-cwd-")
    makeCarrier(root, `| \`${idOf(1)}\` | 四级时间源 | 建档时：当场打点优先 | common | [common.md](./common.md) |`)

    const report = conventionsStatus(root, cwd)
    expect(report.form).toBe("v3")
    expect(report.items.filter((i) => i.message.includes("不合稳定 ID 形态"))).toEqual([])
  })

  it("首列为补零 ID 时告警并给出去补零写法", () => {
    const root = makeDir("fxts-tk-status-idpad-")
    const cwd = makeDir("fxts-tk-status-idpad-cwd-")
    makeCarrier(root, "| C-001 | 四级时间源 | 建档时：当场打点优先 | common | [common.md](./common.md) |")

    const report = conventionsStatus(root, cwd)
    const hits = report.items.filter((i) => i.scope === "索引" && i.message.includes("补零"))
    expect(hits).toHaveLength(1)
    expect(hits[0]!.message).toContain("应写作 C-1")
    // 补零属形态问题，不再重复报「不合稳定 ID 形态」
    expect(report.items.filter((i) => i.message.includes("不合稳定 ID 形态"))).toEqual([])
  })

  it("索引表存在重复 ID 时告警", () => {
    const root = makeDir("fxts-tk-status-dupid-")
    const cwd = makeDir("fxts-tk-status-dupid-cwd-")
    makeCarrier(
      root,
      `| ${idOf(1)} | 四级时间源 | 建档时：当场打点优先 | common | [common.md](./common.md) |
| ${idOf(1)} | 路径书写 | 仓库根相对路径 | common | common.md |`,
    )

    const report = conventionsStatus(root, cwd)
    expect(report.items.filter((i) => i.message.includes(`索引表存在重复 ID ${idOf(1)}`))).toHaveLength(1)
  })

  it("索引表被空行隔断时告警，后续条目不再静默丢失", () => {
    const root = makeDir("fxts-tk-status-break-")
    const cwd = makeDir("fxts-tk-status-break-cwd-")
    makeCarrier(
      root,
      `| ${idOf(1)} | 四级时间源 | 建档时：当场打点优先 | common | [common.md](./common.md) |

| ${idOf(2)} | 路径书写 | 写路径时：仓库根相对路径 | common | [common.md](./common.md) |`,
    )

    const report = conventionsStatus(root, cwd)
    expect(report.items.filter((i) => i.message.includes("索引表被隔断"))).toHaveLength(1)
  })

  it("history.md 的活跃 ID 不在索引表时告警", () => {
    const root = makeDir("fxts-tk-status-history-")
    const cwd = makeDir("fxts-tk-status-history-cwd-")
    makeCarrier(root, cleanRows, {
      extra: {
        [HISTORY_FILE]: `${HISTORY_TITLE}\n\n${HISTORY_TABLE_HEADER}\n| --- | --- | --- |\n| \`C-9\` | 新立：测试条目 | 任务 |\n`,
      },
    })

    const report = conventionsStatus(root, cwd)
    expect(report.items.filter((i) => i.message.includes("活跃条目 C-9 未出现在索引表"))).toHaveLength(1)
  })

  it("当前语义写成纯采用式指针时告警", () => {
    const root = makeDir("fxts-tk-status-pointer-")
    const cwd = makeDir("fxts-tk-status-pointer-cwd-")
    makeCarrier(root, `| ${idOf(1)} | 四级时间源 | 本仓口径：采用概念「单一真源」 | common | [common.md](./common.md) |`)

    const report = conventionsStatus(root, cwd)
    expect(report.items.filter((i) => i.message.includes("纯指针"))).toHaveLength(1)
  })

  it("源列重复本行 ID 时告警", () => {
    const root = makeDir("fxts-tk-status-selfid-")
    const cwd = makeDir("fxts-tk-status-selfid-cwd-")
    makeCarrier(root, `| ${idOf(1)} | 四级时间源 | 建档时：当场打点优先 | common | [common.md](./common.md) C-1 |`)

    const report = conventionsStatus(root, cwd)
    expect(report.items.filter((i) => i.message.includes("重复本行 ID"))).toHaveLength(1)
  })

  it("归属悬空时告警，保留归属 common / index 不误报", () => {
    const root = makeDir("fxts-tk-status-owner-")
    const cwd = makeDir("fxts-tk-status-owner-cwd-")
    makeCarrier(
      root,
      `| ${idOf(1)} | 四级时间源 | 建档时：当场打点优先 | web | [common.md](./common.md) |
| ${idOf(2)} | 建档评估 | 建档时：先查后写 | common | [common.md](./common.md) |
| ${idOf(3)} | 路径书写 | 写路径时：仓库根相对路径 | index | [common.md](./common.md) |
| ${idOf(4)} | 测试不复刻 | 写测试时：期望值取真实实现 | mobile | [common.md](./common.md) |`,
    )

    const report = conventionsStatus(root, cwd)
    const dangling = report.items.filter((i) => i.message.includes("不在端清单"))
    expect(dangling).toHaveLength(1)
    expect(dangling.some((i) => i.message.includes("mobile") && i.message.includes("端清单登记"))).toBe(true)
  })

  it("归属取已存在的分类标签分册名时不判悬空", () => {
    const root = makeDir("fxts-tk-status-label-")
    const cwd = makeDir("fxts-tk-status-label-cwd-")
    const build = `# 构建规范

## ${idOf(1)}. 构建口径

以 pnpm 为准。
`
    makeCarrier(root, `| ${idOf(1)} | 构建口径 | 构建时：以 pnpm 为准 | build | [build.md](./build.md) |`, { extra: { "build.md": build } })

    const report = conventionsStatus(root, cwd)
    expect(report.items.filter((i) => i.message.includes("不在端清单"))).toEqual([])
    expect(report.items.filter((i) => i.message.includes("在索引表中无对应条目"))).toEqual([])
    expect(report.warnings).toBe(0)
  })

  it("归属 common 且语义含端限定语并提及端名时提示确认是否下沉", () => {
    const root = makeDir("fxts-tk-status-common-")
    const cwd = makeDir("fxts-tk-status-common-cwd-")
    makeCarrier(root, `| ${idOf(1)} | 网页端缓存 | 写缓存时：仅 web 端缓存走 CDN | common | [common.md](./common.md) |`)

    const report = conventionsStatus(root, cwd)
    const hits = report.items.filter((i) => i.message.includes("确认是否应下沉为端归属"))
    expect(hits).toHaveLength(1)
    expect(hits[0]!.message).toContain("web")
  })

  it("归属 common 语义提及端名但为例举（无端限定语）时不误报", () => {
    const root = makeDir("fxts-tk-status-common-fp-")
    const cwd = makeDir("fxts-tk-status-common-fp-cwd-")
    makeCarrier(root, `| ${idOf(1)} | 缓存口径 | 写缓存时：web 端缓存走 CDN | common | [common.md](./common.md) |`)

    const report = conventionsStatus(root, cwd)
    expect(report.items.filter((i) => i.message.includes("确认是否应下沉为端归属"))).toEqual([])
    expect(report.warnings).toBe(0)
  })

  it("端限定语后提及端名时大小写不敏感（大写 Web 亦命中）", () => {
    const root = makeDir("fxts-tk-status-common-case-")
    const cwd = makeDir("fxts-tk-status-common-case-cwd-")
    makeCarrier(root, `| ${idOf(1)} | 网页端缓存 | 写缓存时：仅 Web 端缓存走 CDN | common | [common.md](./common.md) |`)

    const report = conventionsStatus(root, cwd)
    const hits = report.items.filter((i) => i.message.includes("确认是否应下沉为端归属"))
    expect(hits).toHaveLength(1)
    expect(hits[0]!.message).toContain("web")
  })

  it("分册小节在索引表中无对应条目时告警，有对应条目的小节不告警", () => {
    const root = makeDir("fxts-tk-status-orphan-")
    const cwd = makeDir("fxts-tk-status-orphan-cwd-")
    const common = `# 公共规范

## ${idOf(1)}. 四级时间源

当场打点优先，禁止估算。

## C-9. 孤立小节

与索引表无对应条目。
`
    makeCarrier(root, cleanRows, { extra: { "common.md": common } })

    const report = conventionsStatus(root, cwd)
    const orphan = report.items.filter((i) => i.message.includes("在索引表中无对应条目"))
    expect(orphan).toHaveLength(1)
    expect(orphan.some((i) => i.message.includes("common.md") && i.message.includes("C-9") && i.message.includes("index.md"))).toBe(true)
  })
})

describe("索引语义路由写法体检", () => {
  it("「当前语义」超过上限时提示改写为路由写法，只提示不阻断结论", () => {
    const root = makeDir("fxts-tk-status-route-long-")
    const cwd = makeDir("fxts-tk-status-route-long-cwd-")
    // 路由写法须含全角冒号，长度口径仍按整格字符数
    const tooLong = "适".repeat(SEMANTIC_MAX_CHARS) + "："
    makeCarrier(root, `| ${idOf(1)} | 长语义 | ${tooLong} | common | [common.md](./common.md) |`)

    const report = conventionsStatus(root, cwd)
    const hits = report.items.filter((i) => i.message.includes("路由写法"))
    expect(hits).toHaveLength(1)
    expect(hits[0]!.level).toBe("warn")
    expect(hits[0]!.scope).toBe("索引")
    expect(hits[0]!.message).toContain(idOf(1))
    expect(hits[0]!.message).toContain(String(SEMANTIC_MAX_CHARS))
  })

  it("「当前语义」恰在上限内时不告警", () => {
    const root = makeDir("fxts-tk-status-route-edge-")
    const cwd = makeDir("fxts-tk-status-route-edge-cwd-")
    const exact = "适".repeat(SEMANTIC_MAX_CHARS - 1) + "："
    makeCarrier(root, `| ${idOf(1)} | 边界语义 | ${exact} | common | [common.md](./common.md) |`)

    const report = conventionsStatus(root, cwd)
    expect(report.items.filter((i) => i.message.includes("路由写法"))).toEqual([])
    expect(report.warnings).toBe(0)
  })
})

describe("退休台账体检", () => {
  it("存在 retired.md 却定位不到退休表时告警", () => {
    const root = makeDir("fxts-tk-status-retired-")
    const cwd = makeDir("fxts-tk-status-retired-cwd-")
    makeCarrier(root, cleanRows, { extra: { [RETIRED_FILE]: `${RETIRED_TITLE}\n\n| ID | 规则 |\n| --- | --- |\n` } })

    const report = conventionsStatus(root, cwd)
    const hits = report.items.filter((i) => i.message.includes(`${RETIRED_FILE} 未定位到退休表`))
    expect(hits).toHaveLength(1)
    expect(hits[0]!.message).toContain(RETIRED_ANCHOR_HEADER)
  })

  it("退休 ID 与常驻索引活跃 ID 重叠时告警", () => {
    const root = makeDir("fxts-tk-status-retired-overlap-")
    const cwd = makeDir("fxts-tk-status-retired-overlap-cwd-")
    const retired = `${RETIRED_SKELETON}| ${idOf(1)} | 旧口径 | 已冻结语义 | common | — | — | 已删分册小节 \`common.md\` |\n`
    makeCarrier(root, cleanRows, { extra: { [RETIRED_FILE]: retired } })

    const report = conventionsStatus(root, cwd)
    const hits = report.items.filter((i) => i.message.includes(`同时存在于索引表与 ${RETIRED_FILE}`))
    expect(hits).toHaveLength(1)
    expect(hits[0]!.message).toContain(idOf(1))
  })

  it("退休台账合规（迁出条目与活跃条目无重叠）时不告警", () => {
    const root = makeDir("fxts-tk-status-retired-ok-")
    const cwd = makeDir("fxts-tk-status-retired-ok-cwd-")
    const retired = `${RETIRED_TITLE}\n\n${RETIRED_TABLE_HEADER}\n| --- | --- | --- | --- | --- | --- | --- |\n| ${idOf(9)} | 旧构建口径 | 以 npm 为准 | common | — | — | 已删分册小节 \`common.md\` |\n`
    makeCarrier(root, cleanRows, { extra: { [RETIRED_FILE]: retired } })

    const report = conventionsStatus(root, cwd)
    expect(report.items.filter((i) => i.message.includes(RETIRED_FILE))).toEqual([])
    expect(report.warnings).toBe(0)
  })
})

describe("入口层体检", () => {
  it("无壳时只出提示不计入问题数，干净载体结论为无待处理项", () => {
    const root = makeDir("fxts-tk-status-noshell-")
    const cwd = makeDir("fxts-tk-status-noshell-cwd-")
    makeCarrier(root, cleanRows)

    const report = conventionsStatus(root, cwd)
    expect(report.initialized).toBe(true)
    expect(report.form).toBe("v3")
    expect(report.carrierVersion).toBe(CARRIER_VERSION)
    expect(report.entries).toBe(1)
    expect(report.shells).toEqual([])
    expect(report.warnings).toBe(0)
    expect(report.items.filter((i) => i.scope === "入口层" && i.level === "info" && i.message.includes("未找到入口壳"))).toHaveLength(1)
    expect(report.summary).toContain(`载体 ${report.form}`)
    expect(report.summary).toContain("无待处理项")
  })

  it("源仓库现场（package.json 的 name 为 @fxri/toolkit）同样提示补生成入口壳", () => {
    const root = makeDir("fxts-tk-status-src-")
    const cwd = makeDir("fxts-tk-status-src-cwd-")
    makeCarrier(root, cleanRows)
    writeFileSync(join(cwd, "package.json"), JSON.stringify({ name: "@fxri/toolkit", version: "0.0.0" }), "utf8")

    const report = conventionsStatus(root, cwd)
    expect(report.shells).toEqual([])
    expect(report.warnings).toBe(0)
    expect(report.items.filter((i) => i.scope === "入口层" && i.message.includes("toolkit task init"))).toHaveLength(1)
    expect(report.items.filter((i) => i.scope === "入口层" && i.message.includes("本包源仓库不生成入口壳"))).toHaveLength(0)
  })

  it("多壳标记版本与当前 toolkit 不一致（含无标记）时合并为一条并列出落点", () => {
    const root = makeDir("fxts-tk-status-shellver-")
    const cwd = makeDir("fxts-tk-status-shellver-cwd-")
    makeCarrier(root, cleanRows)
    writeShell(cwd, ".trae/skills", `---\nname: ${ENTRY_SHELL_NAME}\n---\n\n<!-- toolkit-conventions-entry: v1.0 -->\n`)
    writeShell(cwd, ".windsurf/skills", `---\nname: ${ENTRY_SHELL_NAME}\n---\n\n无标记壳\n`)

    const report = conventionsStatus(root, cwd)
    expect(report.shells).toHaveLength(2)
    const versionItems = report.items.filter((i) => i.message.includes("入口壳标记与当前 toolkit"))
    expect(versionItems).toHaveLength(1)
    expect(versionItems[0]!.message).toContain("共 2 处")
    expect(versionItems[0]!.message).toContain(`.trae/skills/${ENTRY_SHELL_NAME}/${SKILL_ENTRY}（标记 v1.0）`)
    expect(versionItems[0]!.message).toContain(`.windsurf/skills/${ENTRY_SHELL_NAME}/${SKILL_ENTRY}（标记 无）`)
    expect(report.summary).toContain("1 项待处理")
  })

  // 真 git 用例：子进程启动在高负载下会超过 vitest 默认 5s，单例放宽，全局 testTimeout 保持默认
  it("壳被 gitignore 覆盖时告警并内联落点路径", { timeout: 15000 }, () => {
    const root = makeDir("fxts-tk-status-shellign-")
    const cwd = makeDir("fxts-tk-status-shellign-cwd-")
    makeCarrier(root, cleanRows)
    execSync("git init -q", { cwd })
    writeFileSync(join(cwd, ".gitignore"), ".trae/skills/\n", "utf8")
    // 写完整模板正文：只写标记会同时命中「正文与模板不一致」
    mkdirSync(join(cwd, ".trae", "skills", ENTRY_SHELL_NAME), { recursive: true })
    writeFileSync(join(cwd, ".trae", "skills", ENTRY_SHELL_NAME, SKILL_ENTRY), buildEntryShell(), "utf8")

    const report = conventionsStatus(root, cwd)
    expect(report.shells.filter((s) => s.ignored)).toHaveLength(1)
    const ignoredItems = report.items.filter((i) => i.message.includes("被 gitignore 覆盖"))
    expect(ignoredItems).toHaveLength(1)
    expect(ignoredItems[0]!.message).toContain(`.trae/skills/${ENTRY_SHELL_NAME}/${SKILL_ENTRY}`)
    // 版本一致，此处只应有一条问题
    expect(report.warnings).toBe(1)
  })

  it("壳标记版本一致且未被忽略时不产生入口层问题", () => {
    const root = makeDir("fxts-tk-status-shellok-")
    const cwd = makeDir("fxts-tk-status-shellok-cwd-")
    makeCarrier(root, cleanRows)
    // 写完整模板正文：标记一致但正文不同会被判为「正文与模板不一致」
    mkdirSync(join(cwd, ".trae", "skills", ENTRY_SHELL_NAME), { recursive: true })
    writeFileSync(join(cwd, ".trae", "skills", ENTRY_SHELL_NAME, SKILL_ENTRY), buildEntryShell(), "utf8")

    const report = conventionsStatus(root, cwd)
    expect(report.shells.filter((s) => s.version === ENTRY_VERSION.major && s.minor === ENTRY_VERSION.minor)).toHaveLength(1)
    expect(report.shells.filter((s) => s.ignored)).toEqual([])
    expect(report.items.filter((i) => i.scope === "入口层")).toEqual([])
    expect(report.warnings).toBe(0)
    expect(report.summary).toContain("入口壳 1 个")
  })

  it("候选目录已存在但缺壳时报入口壳缺口，并指向 task init", () => {
    const root = makeDir("fxts-tk-status-shellgap-")
    const cwd = makeDir("fxts-tk-status-shellgap-cwd-")
    makeCarrier(root, cleanRows)
    // 一处有完整壳，另一处候选目录存在但缺壳
    mkdirSync(join(cwd, ".trae", "skills", ENTRY_SHELL_NAME), { recursive: true })
    writeFileSync(join(cwd, ".trae", "skills", ENTRY_SHELL_NAME, SKILL_ENTRY), buildEntryShell(), "utf8")
    mkdirSync(join(cwd, ".claude", "skills"), { recursive: true })

    const report = conventionsStatus(root, cwd)
    const gap = report.items.filter((i) => i.message.includes("入口壳缺口"))
    expect(gap).toHaveLength(1)
    expect(gap[0]!.message).toContain(".claude/skills")
    expect(gap[0]!.message).toContain("toolkit task init")
  })

  it("候选目录不存在时不报入口壳缺口", () => {
    const root = makeDir("fxts-tk-status-shellnodir-")
    const cwd = makeDir("fxts-tk-status-shellnodir-cwd-")
    makeCarrier(root, cleanRows)
    mkdirSync(join(cwd, ".trae", "skills", ENTRY_SHELL_NAME), { recursive: true })
    writeFileSync(join(cwd, ".trae", "skills", ENTRY_SHELL_NAME, SKILL_ENTRY), buildEntryShell(), "utf8")

    const report = conventionsStatus(root, cwd)
    expect(report.items.filter((i) => i.message.includes("入口壳缺口"))).toEqual([])
  })
})

describe("表格形态体检", () => {
  it("载体表格被列对齐填充时报一条告警并指向 conventions format", () => {
    const root = makeDir("fxts-tk-status-table-")
    const cwd = makeDir("fxts-tk-status-table-cwd-")
    makeCarrier(root, `| ${idOf(1)}     | 四级时间源 | 建档时：当场打点优先 | common | [common.md](./common.md) |`)

    const report = conventionsStatus(root, cwd)
    const hits = report.items.filter((i) => i.message.includes("表格存在列对齐填充"))
    expect(hits).toHaveLength(1)
    expect(hits[0]!.level).toBe("warn")
    expect(hits[0]!.scope).toBe("形态")
    expect(hits[0]!.message).toContain("toolkit convention format")
    // 命中文件以任务区相对路径内联
    expect(hits[0]!.message).toContain("conventions/index.md（1 行）")
  })

  it("表格均为紧凑形态时不产生表格形态告警", () => {
    const root = makeDir("fxts-tk-status-table-ok-")
    const cwd = makeDir("fxts-tk-status-table-ok-cwd-")
    makeCarrier(root, cleanRows)

    const report = conventionsStatus(root, cwd)
    expect(report.items.filter((i) => i.message.includes("列对齐填充"))).toEqual([])
  })
})

describe("表形态残留体检", () => {
  // 以良构载体为底，按用例给定内容落 index / history（用于构造残留列与旧表头现场）
  function writeCarrier(root: string, index: string, extra: Record<string, string> = {}): void {
    const dir = join(root, "conventions")
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, "index.md"), index, "utf8")
    writeFileSync(join(dir, "history.md"), `${HISTORY_TITLE}\n`, "utf8")
    for (const [name, content] of Object.entries(extra)) writeFileSync(join(dir, name), content, "utf8")
  }

  // v3 标记 + 端清单 + 指定索引表两行
  const carrierIndex = (tableLines: string): string => `${CARRIER_MARKER}
${INDEX_TITLE}

## 一、端清单

| 端名 | 说明 |
| --- | --- |
| web | 网页端 |

## 二、索引

${tableLines}
`

  it("v3 载体索引表列集合偏离 v3 规范时软告警（须恰好五列）", () => {
    const root = makeDir("fxts-tk-status-shape-col-")
    const cwd = makeDir("fxts-tk-status-shape-col-cwd-")
    // 第 5 列残留 v2 的「状态」列（非「单一事实源」），列集合与次序均不同于 v3 五列
    writeCarrier(
      root,
      carrierIndex(`| ${ID_HEADER} | 规则 | ${INDEX_ANCHOR_HEADER} | 归属 | 状态 |
| --- | --- | --- | --- | --- |
| ${idOf(1)} | 四级时间源 | 当场打点优先 | common | 生效 |`),
    )

    const report = conventionsStatus(root, cwd)
    expect(report.form).toBe("v3")
    const hits = report.items.filter((i) => i.message.includes("偏离 v3 规范") && i.message.includes(INDEX_FILE))
    expect(hits).toHaveLength(1)
    expect(hits[0]!.level).toBe("warn")
    expect(hits[0]!.scope).toBe("形态")
    // 应然 / 实然列集合均内联
    expect(hits[0]!.message).toContain("状态")
    expect(hits[0]!.message).toContain(SOURCE_HEADER)
  })

  it("v3 载体索引表列数不足五列时同样软告警", () => {
    const root = makeDir("fxts-tk-status-shape-col-n-")
    const cwd = makeDir("fxts-tk-status-shape-col-n-cwd-")
    // 三列表头配三格分隔：列数即偏离 v3 五列
    writeCarrier(
      root,
      carrierIndex(`| ${ID_HEADER} | 规则 | ${INDEX_ANCHOR_HEADER} |
| --- | --- | --- |
| ${idOf(1)} | 四级时间源 | 当场打点优先 |`),
    )

    const report = conventionsStatus(root, cwd)
    const hits = report.items.filter((i) => i.message.includes("偏离 v3 规范") && i.message.includes(INDEX_FILE))
    expect(hits).toHaveLength(1)
    expect(hits[0]!.level).toBe("warn")
  })

  it("v3 载体 history.md 表头偏离 v3 规范时软告警", () => {
    const root = makeDir("fxts-tk-status-shape-hist-")
    const cwd = makeDir("fxts-tk-status-shape-hist-cwd-")
    makeCarrier(root, cleanRows)
    writeFileSync(join(root, "conventions", "history.md"), `${HISTORY_TITLE}\n\n| 规则 ID / 名称 | 修订内容 | 修订来源任务 |\n| --- | --- | --- |\n`, "utf8")

    const report = conventionsStatus(root, cwd)
    const hits = report.items.filter((i) => i.message.includes("表头偏离 v3 规范") && i.message.includes(HISTORY_FILE))
    expect(hits).toHaveLength(1)
    expect(hits[0]!.level).toBe("warn")
    expect(hits[0]!.message).toContain(ID_HEADER)
  })

  it("v3 载体 retired.md 表头偏离 v3 规范时软告警", () => {
    const root = makeDir("fxts-tk-status-shape-ret-")
    const cwd = makeDir("fxts-tk-status-shape-ret-cwd-")
    makeCarrier(root, cleanRows, {
      extra: { [RETIRED_FILE]: `${RETIRED_TITLE}\n\n| 规则 ID / 名称 | 规则 | ${RETIRED_ANCHOR_HEADER} |\n| --- | --- | --- |\n` },
    })

    const report = conventionsStatus(root, cwd)
    const hits = report.items.filter((i) => i.message.includes("表头偏离 v3 规范") && i.message.includes(RETIRED_FILE))
    expect(hits).toHaveLength(1)
    expect(hits[0]!.level).toBe("warn")
    expect(hits[0]!.message).toContain(ID_HEADER)
  })

  it("载体文件内表头与分隔行列数不一致时软告警", () => {
    const root = makeDir("fxts-tk-status-shape-cols-")
    const cwd = makeDir("fxts-tk-status-shape-cols-cwd-")
    // 分册内一张三列表头配两格分隔行：列数脱节
    makeCarrier(root, cleanRows, { extra: { "web.md": "# web 规范\n\n| 甲 | 乙 | 丙 |\n| --- | --- |\n| 1 | 2 |\n" } })

    const report = conventionsStatus(root, cwd)
    const hits = report.items.filter((i) => i.message.includes("表头与分隔行列数不一致"))
    expect(hits).toHaveLength(1)
    expect(hits[0]!.level).toBe("warn")
    expect(hits[0]!.scope).toBe("形态")
    expect(hits[0]!.message).toContain("web.md")
    expect(hits[0]!.message).toContain("第 3 行")
  })

  it("载体文件内表格被 fenced code block 包裹时不参与列数检测", () => {
    const root = makeDir("fxts-tk-status-shape-fence-")
    const cwd = makeDir("fxts-tk-status-shape-fence-cwd-")
    // 围栏内的表头 + 分隔行属示例，列数脱节不参与检测
    makeCarrier(root, cleanRows, { extra: { "web.md": "# web 规范\n\n```md\n| 甲 | 乙 | 丙 |\n| --- | --- |\n| 1 | 2 |\n```\n" } })

    const report = conventionsStatus(root, cwd)
    expect(report.items.filter((i) => i.message.includes("表头与分隔行列数不一致"))).toEqual([])
  })

  it("良构 v3 载体不产生表形态偏离告警", () => {
    const root = makeDir("fxts-tk-status-shape-ok-")
    const cwd = makeDir("fxts-tk-status-shape-ok-cwd-")
    makeCarrier(root, cleanRows)

    const report = conventionsStatus(root, cwd)
    expect(report.form).toBe("v3")
    expect(report.items.filter((i) => i.message.includes("偏离 v3 规范") || i.message.includes("行列数不一致"))).toEqual([])
  })
})

describe("分册残留确立来源体检", () => {
  it("分册内残留「确立来源」子项时软告警并给出文件名与行号", () => {
    const root = makeDir("fxts-tk-status-stray-src-")
    const cwd = makeDir("fxts-tk-status-stray-src-cwd-")
    makeCarrier(root, cleanRows, { extra: { "web.md": "# web 规范\n\n## C-1. 示例\n\n- **要求**：示例。\n- **确立来源**：20261001 某任务。\n" } })

    const report = conventionsStatus(root, cwd)
    const hits = report.items.filter((i) => i.message.includes("残留「确立来源」子项"))
    expect(hits).toHaveLength(1)
    expect(hits[0]!.level).toBe("warn")
    expect(hits[0]!.scope).toBe("形态")
    expect(hits[0]!.message).toContain("web.md")
    expect(hits[0]!.message).toContain("第 6 行")
  })

  it("分册内同一文件多处残留时只报首个命中行并计余量", () => {
    const root = makeDir("fxts-tk-status-stray-src-many-")
    const cwd = makeDir("fxts-tk-status-stray-src-many-cwd-")
    makeCarrier(root, cleanRows, { extra: { "web.md": "# web 规范\n\n- 确立来源：甲。\n\n- **确立来源**：乙。\n" } })

    const report = conventionsStatus(root, cwd)
    const hits = report.items.filter((i) => i.message.includes("残留「确立来源」子项"))
    expect(hits).toHaveLength(1)
    expect(hits[0]!.message).toContain("第 3 行")
    expect(hits[0]!.message).toContain("（另有 1 处）")
  })

  it("分册内无「确立来源」子项时不告警", () => {
    const root = makeDir("fxts-tk-status-stray-src-ok-")
    const cwd = makeDir("fxts-tk-status-stray-src-ok-cwd-")
    makeCarrier(root, cleanRows, { extra: { "web.md": "# web 规范\n\n## C-1. 示例\n\n- **要求**：示例。\n- **理由**：示例。\n" } })

    const report = conventionsStatus(root, cwd)
    expect(report.items.filter((i) => i.message.includes("残留「确立来源」子项"))).toEqual([])
  })

  it("分册内「确立来源」行位于 fenced code block 内时按示例处理不告警", () => {
    const root = makeDir("fxts-tk-status-stray-src-fence-")
    const cwd = makeDir("fxts-tk-status-stray-src-fence-cwd-")
    makeCarrier(root, cleanRows, { extra: { "web.md": "# web 规范\n\n```md\n- **确立来源**：示例。\n```\n" } })

    const report = conventionsStatus(root, cwd)
    expect(report.items.filter((i) => i.message.includes("残留「确立来源」子项"))).toEqual([])
  })
})

describe("演进记录首列体检", () => {
  // 演进记录假现场：表头 + 分隔行 + 数据行（首列形态由用例给定）
  const makeHistory = (rows: string): string =>
    `${HISTORY_TITLE}\n\n${HISTORY_TABLE_HEADER}\n| --- | --- | --- |\n${rows}\n`

  it("v3 载体首列为规则名而非稳定 ID 时告警，提示人工补录", () => {
    const root = makeDir("fxts-tk-status-hid-")
    const cwd = makeDir("fxts-tk-status-hid-cwd-")
    makeCarrier(root, cleanRows, { extra: { "history.md": makeHistory("| 四级时间源 | 当场打点优先 | 建档评估 |\n") } })

    const report = conventionsStatus(root, cwd)
    const hits = report.items.filter((i) => i.message.includes("行首列不是稳定的规则 ID"))
    expect(hits).toHaveLength(1)
    expect(hits[0]!.level).toBe("warn")
    expect(hits[0]!.scope).toBe("形态")
  })

  it("v3 载体首列均为行内代码包裹的稳定 ID 时不告警", () => {
    const root = makeDir("fxts-tk-status-hid-ok-")
    const cwd = makeDir("fxts-tk-status-hid-ok-cwd-")
    makeCarrier(
      root,
      `${cleanRows}\n| ${idOf(2)} | 路径书写 | 写路径时：仓库根相对路径 | common | [common.md](./common.md) |`,
      { extra: { "history.md": makeHistory(`| \`${idOf(1)}\` | 当场打点优先 | 建档评估 |\n| \`${idOf(2)}\` | 先查后写 | 建档评估 |\n`) } },
    )

    const report = conventionsStatus(root, cwd)
    expect(report.items.filter((i) => i.message.includes("行首列不是稳定的规则 ID"))).toEqual([])
    expect(report.warnings).toBe(0)
  })

  it("v3 载体首列为补零 ID 时告警并给出去补零写法", () => {
    const root = makeDir("fxts-tk-status-hid-pad-")
    const cwd = makeDir("fxts-tk-status-hid-pad-cwd-")
    makeCarrier(root, cleanRows, { extra: { "history.md": makeHistory("| C-001 | 当场打点优先 | 建档评估 |\n") } })

    const report = conventionsStatus(root, cwd)
    const hits = report.items.filter((i) => i.message.includes("补零 ID"))
    expect(hits).toHaveLength(1)
    expect(hits[0]!.message).toContain("应写作 C-1")
    // 补零行不再混入「首列不是稳定 ID」的告警
    expect(report.items.filter((i) => i.message.includes("行首列不是稳定的规则 ID"))).toEqual([])
  })
})

describe("resolveCarrierRoot 体检扫描根推导", () => {
  it("任务目录位于仓库内时取仓库根", () => {
    const repo = makeDir("fxts-tk-root-repo-")
    const tasksDir = join(repo, ".tasks")
    mkdirSync(tasksDir, { recursive: true })
    writeFileSync(join(repo, "package.json"), "{}\n", "utf8")
    expect(resolveCarrierRoot(tasksDir)).toBe(repo)
  })

  it("任务区即仓库根时取该目录自身", () => {
    const root = makeDir("fxts-tk-root-self-")
    mkdirSync(join(root, ".git"), { recursive: true })
    expect(resolveCarrierRoot(root)).toBe(root)
  })

  it("两处都没有仓库标记时回落到调用方基准", () => {
    const loose = makeDir("fxts-tk-root-loose-")
    const fallback = makeDir("fxts-tk-root-fallback-")
    expect(resolveCarrierRoot(join(loose, ".tasks"), fallback)).toBe(fallback)
  })
})
