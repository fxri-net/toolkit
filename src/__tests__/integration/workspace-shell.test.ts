// 工作区根路由壳单测：区块合并、agent 检测、项目入口与版本兼容
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { setHomeDirForTest } from "../../config"
import { ENV_AGENT } from "../../env"
import { resolveProject } from "../../scope/project-root"
import { tempDir } from "../helpers"
import { WORKSPACE_MARKER_FILE, renderWorkspaceMarker } from "../../workspace/marker"
import {
  WORKSPACE_BLOCK_END,
  WORKSPACE_BLOCK_START,
  WORKSPACE_POINTER_END,
  WORKSPACE_POINTER_START,
  WORKSPACE_SCHEMA_VERSION,
  WorkspaceShellError,
  collectWorkspaceProjects,
  detectWorkspaceAgent,
  inspectWorkspaceShell,
  planWorkspaceInit,
  pointerForAgent,
  renderPointerBlock,
  renderWorkspaceBlock,
  upsertBlock,
} from "../../workspace/shell"

const fixtures: string[] = []

// 临时容器：项目用 .git 目录标记，避免 findProjects 继续下钻
function makeContainer(projects: Record<string, { conventions?: string; agents?: string }> = {}): string {
  const root = tempDir("fxts-tk-wshell-")
  fixtures.push(root)
  for (const [name, files] of Object.entries(projects)) {
    mkdirSync(join(root, name, ".git"), { recursive: true })
    if (files.conventions !== undefined) {
      const file = join(root, name, ".toolkit", "charter", "index.md")
      mkdirSync(join(file, ".."), { recursive: true })
      writeFileSync(file, files.conventions, "utf8")
    }
    if (files.agents !== undefined) writeFileSync(join(root, name, "AGENTS.md"), files.agents, "utf8")
  }
  return root
}

afterEach(() => {
  setHomeDirForTest(undefined)
  for (const dir of fixtures.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("工作区根路由壳：区块与项目入口", () => {
  it("项目入口优先项目公约索引，其次项目 AGENTS.md，都无则标记未初始化", () => {
    const root = makeContainer({
      a: { conventions: "# index" },
      b: { agents: "# b" },
      c: {},
    })
    const { projects } = collectWorkspaceProjects(root)
    expect(projects.map((item) => [item.name, item.entry])).toEqual([
      ["a", "a/.toolkit/charter/index.md"],
      ["b", "b/AGENTS.md"],
      ["c", null],
    ])
  })

  it("根目录本身是项目、或下方无项目时拒绝生成", () => {
    const repo = tempDir("fxts-tk-wshell-repo-")
    fixtures.push(repo)
    mkdirSync(join(repo, ".git"))
    expect(() => collectWorkspaceProjects(repo)).toThrow(WorkspaceShellError)
    const empty = tempDir("fxts-tk-wshell-empty-")
    fixtures.push(empty)
    expect(() => collectWorkspaceProjects(empty)).toThrow("没有可识别的项目")
  })

  it("区块渲染带 schemaVersion，触发式文案且不含项目规范正文与 toolkit 能力/命令", () => {
    const block = renderWorkspaceBlock([{ root: "/x/a", name: "a", entry: "a/.toolkit/charter/index.md" }])
    expect(block).toContain(`schemaVersion: ${WORKSPACE_SCHEMA_VERSION}`)
    expect(block).toContain("工作区项目路由：在本目录下开始某项目内任务前，先按目标路径读取该项目的项目公约入口")
    expect(block).toContain("不适用于：不属于任何项目的一次性问答与纯闲聊")
    expect(block).toContain("由 toolkit 生成")
    expect(block).not.toContain("fxri-base-charter")
    expect(block).not.toContain("toolkit charter init")
    expect(block).not.toContain("# index")
  })

  it("合并区块：新建、追加、前置、替换、幂等与标记损坏", () => {
    const block = renderWorkspaceBlock([{ root: "/x/a", name: "a", entry: null }])
    expect(upsertBlock("", block, WORKSPACE_BLOCK_START, WORKSPACE_BLOCK_END).action).toBe("created")
    const appended = upsertBlock("# user\n", block, WORKSPACE_BLOCK_START, WORKSPACE_BLOCK_END)
    expect(appended.action).toBe("appended")
    expect(appended.content.startsWith("# user")).toBe(true)
    const prepended = upsertBlock("# user\n", block, WORKSPACE_BLOCK_START, WORKSPACE_BLOCK_END, "prepend")
    expect(prepended.action).toBe("prepended")
    expect(prepended.content.startsWith(WORKSPACE_BLOCK_START)).toBe(true)
    expect(prepended.content).toContain("# user\n")
    const replaced = upsertBlock(appended.content, block.replace("未初始化", "已初始化"), WORKSPACE_BLOCK_START, WORKSPACE_BLOCK_END)
    expect(replaced.action).toBe("updated")
    expect(replaced.content).toContain("已初始化")
    expect(upsertBlock(replaced.content, block.replace("未初始化", "已初始化"), WORKSPACE_BLOCK_START, WORKSPACE_BLOCK_END).action).toBe("unchanged")
    // 前置口径：区块不在顶部时移到顶部
    const moved = upsertBlock(`# user\n\n${block}\n`, block, WORKSPACE_BLOCK_START, WORKSPACE_BLOCK_END, "prepend")
    expect(moved.action).toBe("updated")
    expect(moved.content.startsWith(WORKSPACE_BLOCK_START)).toBe(true)
    expect(moved.content).toContain("# user")
    expect(() => upsertBlock(WORKSPACE_BLOCK_START, block, WORKSPACE_BLOCK_START, WORKSPACE_BLOCK_END)).toThrow("标记不成对")
  })

  it("CRLF 文件保持 CRLF 行尾", () => {
    const block = renderWorkspaceBlock([{ root: "/x/a", name: "a", entry: null }])
    const merged = upsertBlock("user\r\n", block, WORKSPACE_BLOCK_START, WORKSPACE_BLOCK_END)
    expect(merged.content).toContain("\r\n")
    expect(merged.content.replace(/\r\n/g, "")).not.toContain("\n")
  })

  it("指针区块只指向 AGENTS.md，触发式文案且不复制项目清单", () => {
    const merged = upsertBlock("", renderPointerBlock(), WORKSPACE_POINTER_START, WORKSPACE_POINTER_END)
    expect(merged.content).toContain("工作区项目路由：开始项目内任务前，先读根 `AGENTS.md` 的 `toolkit-workspace` 区块")
    expect(merged.content).toContain("由 toolkit 生成")
    expect(merged.content).not.toContain("a/.toolkit")
  })
})

describe("工作区根路由壳：agent 检测", () => {
  it("显式 agent 优先，并归一 trae-cn / claude-code", () => {
    expect(detectWorkspaceAgent("/tmp", "trae-cn").agent).toBe("trae")
    expect(detectWorkspaceAgent("/tmp", "claude-code").agent).toBe("claude-code")
    expect(detectWorkspaceAgent("/tmp", "generic").detectedBy).toBe("显式指定")
  })

  it("环境变量与会话变量按优先级识别", () => {
    // 隔离用户主目录：全局 workspace.agent 配置优先于会话变量，不隔离会读到真实用户配置
    const emptyHome = tempDir("fxts-tk-wshell-home-")
    fixtures.push(emptyHome)
    setHomeDirForTest(emptyHome)
    const root = makeContainer({})
    expect(detectWorkspaceAgent(root, undefined, { [ENV_AGENT]: "gemini" })).toEqual({
      agent: "gemini-cli",
      detectedBy: "环境变量",
    })
    expect(detectWorkspaceAgent(root, undefined, { TRAE_SESSION_ID: "x" }).agent).toBe("trae")
    expect(detectWorkspaceAgent(root, undefined, { CLAUDE_SESSION_ID: "x" }).agent).toBe("claude-code")
  })

  it("项目目录与 home 配置目录依次回落，最后 generic", () => {
    const root = makeContainer({})
    mkdirSync(join(root, ".claude"))
    // 隔离用户主目录：断言前不隔离会读到真实全局 workspace.agent 配置
    const emptyHome = tempDir("fxts-tk-wshell-home-")
    fixtures.push(emptyHome)
    setHomeDirForTest(emptyHome)
    expect(detectWorkspaceAgent(root, undefined, {}).agent).toBe("claude-code")
    const plain = makeContainer({})
    expect(detectWorkspaceAgent(plain, undefined, {})).toEqual({ agent: "generic", detectedBy: "未识别" })

    // 项目目录：.github/copilot-instructions.md 与 GEMINI.md
    const copilotRoot = makeContainer({})
    mkdirSync(join(copilotRoot, ".github"), { recursive: true })
    writeFileSync(join(copilotRoot, ".github", "copilot-instructions.md"), "# copilot\n", "utf8")
    expect(detectWorkspaceAgent(copilotRoot, undefined, {}).agent).toBe("github-copilot")
    const geminiRoot = makeContainer({})
    writeFileSync(join(geminiRoot, "GEMINI.md"), "# gemini\n", "utf8")
    expect(detectWorkspaceAgent(geminiRoot, undefined, {}).agent).toBe("gemini-cli")

    // home 配置目录：.claude / .trae
    const homeClaude = tempDir("fxts-tk-wshell-home-claude-")
    fixtures.push(homeClaude)
    mkdirSync(join(homeClaude, ".claude"))
    setHomeDirForTest(homeClaude)
    expect(detectWorkspaceAgent(plain, undefined, {})).toEqual({ agent: "claude-code", detectedBy: "home 配置目录" })
    const homeTrae = tempDir("fxts-tk-wshell-home-trae-")
    fixtures.push(homeTrae)
    mkdirSync(join(homeTrae, ".trae"))
    setHomeDirForTest(homeTrae)
    expect(detectWorkspaceAgent(plain, undefined, {})).toEqual({ agent: "trae", detectedBy: "home 配置目录" })
  })

  it("workspace.agent 只认全局 / 本地层，项目层配置不参与", () => {
    const emptyHome = tempDir("fxts-tk-wshell-agent-")
    fixtures.push(emptyHome)
    setHomeDirForTest(emptyHome)
    writeFileSync(join(emptyHome, ".toolkitrc.json"), JSON.stringify({ workspace: { agent: "gemini" } }), "utf8")
    const root = makeContainer({ a: {} })
    writeFileSync(join(root, ".toolkitrc.json"), JSON.stringify({ workspace: { agent: "claude" } }), "utf8")
    expect(detectWorkspaceAgent(root, undefined, {})).toEqual({ agent: "gemini-cli", detectedBy: "workspace.agent 配置" })
  })

  it("非法与暂不支持的 agent 报错", () => {
    expect(() => detectWorkspaceAgent("/tmp", "bogus")).toThrow("不支持的 agent")
    expect(() => detectWorkspaceAgent("/tmp", "cursor")).toThrow("暂不支持 Grok Build 桌面版")
    expect(pointerForAgent("unknown")).toEqual({ file: null, label: "unknown" })
  })
})

describe("工作区根路由壳：初始化计划", () => {
  it("generic 只写 AGENTS.md，trae 额外生成前缀指针", () => {
    const root = makeContainer({ a: {} })
    const generic = planWorkspaceInit(root, { agent: "generic" })
    expect(generic.agentsAction).toBe("create")
    expect(generic.pointerFile).toBeNull()
    const trae = planWorkspaceInit(root, { agent: "trae" })
    expect(trae.pointerFile).toBe(".trae/rules/toolkit-workspace.md")
    expect(trae.pointerAction).toBe("create")
  })

  it("共享入口前置写入：已有用户内容时区块置于文件顶部", () => {
    const root = makeContainer({ a: {} })
    writeFileSync(join(root, "AGENTS.md"), "# 用户内容\n\n用户段落\n", "utf8")
    const plan = planWorkspaceInit(root, { agent: "trae" })
    expect(plan.agentsContent.startsWith(WORKSPACE_BLOCK_START)).toBe(true)
    expect(plan.agentsContent).toContain("# 用户内容\n\n用户段落\n")
    expect(plan.pointerContent?.startsWith(WORKSPACE_POINTER_START)).toBe(true)
  })

  it("未来版本的区块拒绝覆盖，旧版本允许更新", () => {
    const root = makeContainer({ a: {} })
    writeFileSync(
      join(root, "AGENTS.md"),
      `${WORKSPACE_BLOCK_START}\nschemaVersion: 2.0\n${WORKSPACE_BLOCK_END}\n`,
      "utf8",
    )
    expect(() => planWorkspaceInit(root, { agent: "generic" })).toThrow("高于当前 toolkit")
    writeFileSync(
      join(root, "AGENTS.md"),
      `${WORKSPACE_BLOCK_START}\nschemaVersion: 0.9\n${WORKSPACE_BLOCK_END}\n`,
      "utf8",
    )
    expect(planWorkspaceInit(root, { agent: "generic" }).agentsAction).toBe("update")
  })
})

// 按计划落盘：仅供体检用例构造已生成现场
function writePlan(root: string, agent: "generic" | "trae"): void {
  const plan = planWorkspaceInit(root, { agent })
  writeFileSync(plan.agentsFile, plan.agentsContent, "utf8")
  if (plan.pointerFile && plan.pointerContent) {
    const file = join(root, plan.pointerFile)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, plan.pointerContent, "utf8")
  }
}

describe("工作区根路由壳：过期检测", () => {
  it("已同步、缺失、项目变化与入口变化", () => {
    const root = makeContainer({ a: {} })
    expect(inspectWorkspaceShell(root, { agent: "generic" }).state).toBe("missing")
    writePlan(root, "generic")
    expect(inspectWorkspaceShell(root, { agent: "generic" }).state).toBe("up-to-date")

    mkdirSync(join(root, "b", ".git"), { recursive: true })
    const added = inspectWorkspaceShell(root, { agent: "generic" })
    expect(added.state).toBe("drift")
    expect(added.issues.some((issue) => issue.code === "projects-changed")).toBe(true)

    rmSync(join(root, "b"), { recursive: true, force: true })
    writePlan(root, "generic")
    mkdirSync(join(root, "a", ".toolkit", "charter"), { recursive: true })
    writeFileSync(join(root, "a", ".toolkit", "charter", "index.md"), "# index", "utf8")
    const entry = inspectWorkspaceShell(root, { agent: "generic" })
    expect(entry.state).toBe("drift")
    expect(entry.issues.some((issue) => issue.code === "entry-changed")).toBe(true)
  })

  it("标记损坏、版本落后与版本超前", () => {
    const broken = makeContainer({ a: {} })
    writeFileSync(join(broken, "AGENTS.md"), WORKSPACE_BLOCK_START, "utf8")
    const brokenResult = inspectWorkspaceShell(broken, { agent: "generic" })
    expect(brokenResult.state).toBe("drift")
    expect(brokenResult.issues.some((issue) => issue.code === "marker-broken")).toBe(true)

    const legacy = makeContainer({ a: {} })
    writeFileSync(
      join(legacy, "AGENTS.md"),
      `${WORKSPACE_BLOCK_START}\nschemaVersion: 0.9\n${WORKSPACE_BLOCK_END}\n`,
      "utf8",
    )
    expect(inspectWorkspaceShell(legacy, { agent: "generic" }).issues.some((issue) => issue.code === "schema-outdated")).toBe(true)

    const newer = makeContainer({ a: {} })
    writeFileSync(
      join(newer, "AGENTS.md"),
      `${WORKSPACE_BLOCK_START}\nschemaVersion: 2.0\n${WORKSPACE_BLOCK_END}\n`,
      "utf8",
    )
    const newerResult = inspectWorkspaceShell(newer, { agent: "generic" })
    expect(newerResult.state).toBe("up-to-date")
    expect(newerResult.issues.some((issue) => issue.code === "schema-unknown" && issue.level === "warn")).toBe(true)
  })

  it("指针缺失仅告警，不判过期；容器根是项目时不适用", () => {
    const root = makeContainer({ a: {} })
    const plan = planWorkspaceInit(root, { agent: "trae" })
    writeFileSync(plan.agentsFile, plan.agentsContent, "utf8")
    const result = inspectWorkspaceShell(root, { agent: "trae" })
    expect(result.state).toBe("up-to-date")
    expect(result.issues.some((issue) => issue.code === "pointer-missing" && issue.level === "warn")).toBe(true)

    const repo = tempDir("fxts-tk-wshell-repo2-")
    fixtures.push(repo)
    mkdirSync(join(repo, ".git"))
    expect(inspectWorkspaceShell(repo, { agent: "generic" }).state).toBe("not-applicable")
  })

  it("共享入口区块不在顶部按漂移处理", () => {
    const root = makeContainer({ a: {} })
    const plan = planWorkspaceInit(root, { agent: "trae" })
    writeFileSync(plan.agentsFile, `# 用户内容\n\n${plan.agentsContent}`, "utf8")
    const agentsDrift = inspectWorkspaceShell(root, { agent: "trae" })
    expect(agentsDrift.state).toBe("drift")
    expect(agentsDrift.issues.some((issue) => issue.code === "block-not-top")).toBe(true)

    writeFileSync(plan.agentsFile, plan.agentsContent, "utf8")
    const pointerFile = join(root, plan.pointerFile ?? "")
    mkdirSync(dirname(pointerFile), { recursive: true })
    writeFileSync(pointerFile, `# 用户内容\n\n${plan.pointerContent}`, "utf8")
    const pointerDrift = inspectWorkspaceShell(root, { agent: "trae" })
    expect(pointerDrift.state).toBe("drift")
    expect(pointerDrift.issues.some((issue) => issue.code === "pointer-drift")).toBe(true)
  })
})

describe("工作区容器标记", () => {
  it("标记优先于 .git，带仓库的根目录仍能发现下级项目", () => {
    const root = tempDir("fxts-tk-wmarker-")
    fixtures.push(root)
    mkdirSync(join(root, ".git"))
    mkdirSync(join(root, "a", ".git"), { recursive: true })
    expect(resolveProject(root).source).not.toBe("workspace")
    writeFileSync(join(root, WORKSPACE_MARKER_FILE), renderWorkspaceMarker(), "utf8")
    expect(resolveProject(root).source).toBe("workspace")
    expect(collectWorkspaceProjects(root).projects.map((item) => item.name)).toEqual(["a"])
  })

  it("标记非法时生成拒绝、体检报错", () => {
    const root = tempDir("fxts-tk-wmarker-bad-")
    fixtures.push(root)
    mkdirSync(join(root, ".git"))
    mkdirSync(join(root, "a", ".git"), { recursive: true })
    writeFileSync(join(root, WORKSPACE_MARKER_FILE), "{ bad json", "utf8")
    expect(resolveProject(root).source).toBe("workspace")
    expect(() => planWorkspaceInit(root, { agent: "generic" })).toThrow("容器标记异常")
    const result = inspectWorkspaceShell(root, { agent: "generic" })
    expect(result.state).toBe("drift")
    expect(result.issues.some((issue) => issue.code === "marker-invalid")).toBe(true)
  })
})
