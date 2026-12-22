// 作用域配置加载：三层就近覆盖、来源文件与非法值告警
import { mkdirSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { execSync } from "node:child_process"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { resetToolkitConfigCache, setHomeDirForTest } from "../../config"
import { canonicalPath } from "../../git-ignore"
import { findProjectRoot, resolveProject, resolveScope, resetScopeCache, selectWritableProject, setProjectOverride } from "../../scope"
import { tempDir } from "../helpers"

let home = ""
let project = ""
let other = ""

// 写入全局层配置（目录级作用域示例）
function writeGlobal(config: unknown): void {
  writeFileSync(join(home, ".toolkitrc.json"), JSON.stringify(config))
}

beforeEach(() => {
  home = tempDir("fxts-tk-scope-home-")
  project = join(home, "work", "repo")
  other = join(home, "personal")
  mkdirSync(project, { recursive: true })
  mkdirSync(other, { recursive: true })
  setHomeDirForTest(home)
  resetToolkitConfigCache()
  resetScopeCache()
})

afterEach(() => {
  setHomeDirForTest(undefined)
  resetToolkitConfigCache()
  resetScopeCache()
  rmSync(home, { recursive: true, force: true })
})

describe("resolveScope", () => {
  it("未配置时全域生效", () => {
    const report = resolveScope(project)
    expect(report.decision.active).toBe(true)
    expect(report.decision.mode).toBe("all")
    expect(report.decision.sourceFile).toBeNull()
  })

  it("全局白名单按目录生效，项目层可整体覆盖", () => {
    const pattern = `${home.replace(/\\/g, "/")}/work/**`
    writeGlobal({ activation: { mode: "allowlist", include: [pattern] } })
    expect(resolveScope(project).decision.active).toBe(true)
    expect(resolveScope(other).decision.active).toBe(false)

    writeFileSync(join(project, ".toolkitrc.json"), JSON.stringify({ activation: { mode: "all" } }))
    const overridden = resolveScope(project)
    expect(overridden.decision.active).toBe(true)
    expect(overridden.decision.sourceFile?.endsWith(".toolkitrc.json")).toBe(true)
  })

  it("marker 作为附加启用条件，只认 cwd 与 git 根", () => {
    writeGlobal({ activation: { mode: "all", markers: { include: [".toolkit-scope"] } } })
    expect(resolveScope(project).decision.active).toBe(false)
    writeFileSync(join(project, ".toolkit-scope"), "")
    expect(resolveScope(project).decision.active).toBe(true)
  })

  it("非法 mode 告警并回落 all", () => {
    writeGlobal({ activation: { mode: "sometimes" } })
    const report = resolveScope(project)
    expect(report.decision.mode).toBe("all")
    expect(report.warnings.join("\n")).toContain("mode 非法")
  })

  it("判定基准取项目根：子目录按项目根命中并给出迁移提示", () => {
    const subdir = join(project, "src")
    mkdirSync(subdir, { recursive: true })
    writeFileSync(join(project, ".toolkitrc.json"), "{}")
    writeGlobal({ activation: { mode: "allowlist", include: [project.replace(/\\/g, "/")] } })
    const report = resolveScope(subdir)
    expect(report.decision.active).toBe(true)
    expect(report.decision.baseDir.endsWith("repo")).toBe(true)
    expect(report.migrationHint ?? "").toContain("判定基准已改为项目根")
  })

  it("展示路径保留原始大小写，marker 在大写目录下仍可识别", () => {
    const upper = join(home, "Work", "Repo")
    mkdirSync(upper, { recursive: true })
    writeGlobal({ activation: { mode: "all", markers: { include: [".toolkit-scope"] } } })
    writeFileSync(join(upper, ".toolkit-scope"), "")
    const report = resolveScope(upper)
    // 展示值与文件系统判断都用原始大小写，大小写折叠只发生在匹配函数内部
    expect(report.context.cwd.endsWith(join("Work", "Repo"))).toBe(true)
    expect(report.decision.baseDir.endsWith(join("Work", "Repo"))).toBe(true)
    expect(report.decision.active).toBe(true)
  })

  it("旧规则按真实路径写入时给出迁移提示，不改变判定", () => {
    const realPath = join(home, "real-project")
    mkdirSync(join(realPath, ".git"), { recursive: true })
    const link = join(home, "link-project")
    try {
      // Windows 用 junction（无需管理员权限），其余平台用目录软链
      symlinkSync(realPath, link, process.platform === "win32" ? "junction" : "dir")
    } catch {
      // 无符号链接权限时跳过该用例
      return
    }
    // 规则须按真实形态书写：临时目录本身可能是软链（macOS /var）或短名（Windows 8.3）
    const realKey = realpathSync.native(realPath).replace(/\\/g, "/")
    writeGlobal({ activation: { mode: "allowlist", include: [realKey] } })
    const report = resolveScope(link)
    // 字符串口径：按真实路径写的规则不再命中链接路径，结论不生效
    expect(report.decision.active).toBe(false)
    expect(report.migrationHint ?? "").toContain("真实路径")

    // 规则按链接路径书写时本就命中，不应触发迁移提示
    writeGlobal({ activation: { mode: "allowlist", include: [link.replace(/\\/g, "/")] } })
    resetToolkitConfigCache()
    resetScopeCache()
    const matched = resolveScope(link)
    expect(matched.decision.active).toBe(true)
    expect(matched.migrationHint).toBeNull()

    // 只有技能级规则按真实路径书写时同样给出提示
    writeGlobal({
      activation: {
        mode: "allowlist",
        include: [link.replace(/\\/g, "/")],
        skills: { "fxri-plan-review": { exclude: [realKey] } },
      },
    })
    resetToolkitConfigCache()
    const skillHint = resolveScope(link, "fxri-plan-review")
    expect(skillHint.migrationHint ?? "").toContain("真实路径")
  })

  it("配置同长度改写且时间戳未变时仍按新内容判定", () => {
    // 快照指纹只认内容：mtime / size 相同也必须识别改写，否则会复用旧判定
    const first = join(home, "proj-a")
    const second = join(home, "proj-b")
    mkdirSync(first, { recursive: true })
    mkdirSync(second, { recursive: true })
    const fixed = new Date("2026-01-01T00:00:00Z")
    const configFile = join(home, ".toolkitrc.json")
    writeGlobal({ activation: { mode: "allowlist", include: [first.replace(/\\/g, "/")] } })
    utimesSync(configFile, fixed, fixed)
    expect(resolveScope(first).decision.active).toBe(true)
    expect(resolveScope(second).decision.active).toBe(false)

    // 两份白名单路径等长（proj-a / proj-b），字节数与修改时间都被固定
    writeGlobal({ activation: { mode: "allowlist", include: [second.replace(/\\/g, "/")] } })
    utimesSync(configFile, fixed, fixed)
    expect(resolveScope(second).decision.active).toBe(true)
  })

  it("activation 字段类型非法时逐项告警并忽略", () => {
    writeGlobal({ activation: { mode: "all", include: "not-array", exclude: ["", 1], markers: "oops", skills: "oops" } })
    const text = resolveScope(project).warnings.join("\n")
    expect(text).toContain("activation.include 须为字符串数组")
    expect(text).toContain("activation.exclude 有非字符串或空项")
    expect(text).toContain("activation.markers 须为对象")
    expect(text).toContain("activation.skills 须为对象")
  })

  it("activation.skills 非法键与取值逐项告警", () => {
    writeGlobal({ activation: { mode: "all", skills: { "": { exclude: [] }, "re:(": { exclude: [] }, good: "oops" } } })
    const text = resolveScope(project).warnings.join("\n")
    expect(text).toContain("activation.skills 键「」已忽略")
    expect(text).toContain("activation.skills 键「re:(」已忽略")
    expect(text).toContain("activation.skills.good 须为对象")
  })

  it("非法路径规则告警并剔除，不参与判定", () => {
    writeGlobal({ activation: { mode: "allowlist", include: ["re:("] } })
    const report = resolveScope(project)
    expect(report.warnings.join("\n")).toContain("已忽略")
    expect(report.warnings.join("\n")).toContain("修正该通配符")
    expect(report.decision.active).toBe(false)
  })

  it("技能级规则按技能名生效，未命中的技能回落目录级", () => {
    writeGlobal({
      activation: {
        mode: "allowlist",
        include: [project.replace(/\\/g, "/")],
        skills: { "fxri-plan-review": { mode: "denylist", exclude: [project.replace(/\\/g, "/")] } },
      },
    })
    const review = resolveScope(project, "fxri-plan-review")
    expect(review.decision.active).toBe(false)
    expect(review.decision.reason).toContain("技能级规则")
    expect(resolveScope(project, "fxri-base-encoding").decision.active).toBe(true)
  })

  it("技能级规则随所在层整体生效，不跨层合并", () => {
    writeGlobal({ activation: { mode: "denylist", exclude: [`${home.replace(/\\/g, "/")}/work/**`] } })
    writeFileSync(
      join(project, ".toolkitrc.local.json"),
      JSON.stringify({ activation: { skills: { "fxri-plan-review": { mode: "all" } } } }),
    )
    resetToolkitConfigCache()
    const review = resolveScope(project, "fxri-plan-review")
    // 本地层整段覆盖全局层：全局的 exclude 不再参与，技能级规则生效
    expect(review.decision.sourceFile?.endsWith(".toolkitrc.local.json")).toBe(true)
    expect(review.decision.active).toBe(true)
    expect(review.decision.reason).toContain("技能级规则")
    expect(resolveScope(project, "fxri-base-encoding").decision.active).toBe(true)
  })
})

describe("findProjectRoot", () => {
  it("父目录只有 .tasks 时不作为项目根", () => {
    const parent = join(home, "work")
    const repo = join(parent, "repo")
    const sub = join(repo, "src")
    mkdirSync(sub, { recursive: true })
    mkdirSync(join(parent, ".tasks"), { recursive: true })
    expect(findProjectRoot(sub)).toBe(sub)
  })

  it("项目配置与项目产物可定位项目根", () => {
    const repo = join(home, "work", "repo")
    const sub = join(repo, "src")
    mkdirSync(sub, { recursive: true })
    writeFileSync(join(repo, ".toolkitrc.json"), "{}")
    expect(findProjectRoot(sub)).toBe(repo)
    rmSync(join(repo, ".toolkitrc.json"))
    mkdirSync(join(repo, ".agents", "skills"), { recursive: true })
    expect(findProjectRoot(sub)).toBe(repo)
  })

  it("git 根优先于项目标志", { timeout: 15000 }, () => {
    const parent = join(home, "work")
    const repo = join(parent, "repo")
    const sub = join(repo, "src")
    mkdirSync(sub, { recursive: true })
    execSync("git init -q", { cwd: parent })
    writeFileSync(join(repo, ".toolkitrc.json"), "{}")
    expect(findProjectRoot(sub)).toBe(canonicalPath(parent))
  })

  it("盘根无项目标志时回落起点", () => {
    const root = resolve("/")
    expect(findProjectRoot(root)).toBe(root)
  })
})

describe("resolveProject", () => {
  it("git 工作树根优先，来源标记为 git", { timeout: 15000 }, () => {
    const sub = join(project, "packages", "app", "src")
    mkdirSync(sub, { recursive: true })
    execSync("git init -q", { cwd: project })

    const info = resolveProject(sub)
    expect(info.source).toBe("git")
    expect(info.gitRoot).toBe(info.root)
    // 子目录执行也回到工作树根（同盘符下前缀一致即可，避开 macOS 临时目录软链差异）
    expect(canonicalPath(sub).startsWith(info.root)).toBe(true)
    expect(findProjectRoot(sub)).toBe(info.root)
  })

  it("项目配置定位根，来源标记为 config", () => {
    const sub = join(project, "src", "deep")
    mkdirSync(sub, { recursive: true })
    writeFileSync(join(project, ".toolkitrc.json"), "{}")

    const info = resolveProject(sub)
    expect(info.root).toBe(project)
    expect(info.source).toBe("config")
    expect(info.gitRoot).toBeNull()
  })

  it("无任何标志时回落起点，来源标记为 cwd", () => {
    const bare = join(home, "bare", "a", "b")
    mkdirSync(bare, { recursive: true })

    const info = resolveProject(bare)
    expect(info.root).toBe(bare)
    expect(info.source).toBe("cwd")
  })

  it("worktree 的 .git 文件形态同样识别为仓库", { timeout: 20000 }, () => {
    const repo = join(home, "wt-repo")
    const wt = join(home, "wt-linked")
    mkdirSync(repo, { recursive: true })
    execSync("git init -q", { cwd: repo })
    execSync("git -c user.email=a@b -c user.name=a commit -q --allow-empty -m init", { cwd: repo })
    execSync(`git worktree add -q "${wt}" -b wt-branch`, { cwd: repo })

    const info = resolveProject(wt)
    expect(info.source).toBe("git")
    expect(info.root).toBe(canonicalPath(resolve(wt)))
  })

  // 短名 / 软链书写形态与磁盘真实形态指向同一目录：解析结果必须一致，防止只在特定 runner 暴露
  it("短名 / 软链书写形态解析出同一项目根", { timeout: 15000 }, () => {
    const sub = join(project, "alias", "src")
    mkdirSync(sub, { recursive: true })
    writeFileSync(join(project, ".toolkitrc.json"), "{}")
    const native = realpathSync.native(project)
    // 解析结果按契约保留入参书写形态（短名 / 长名各自原样返回），同一目录以真实形态比对
    expect(canonicalPath(resolveProject(project).root)).toBe(canonicalPath(resolveProject(native).root))
    const rootByAlias = findProjectRoot(project)
    const rootByNative = findProjectRoot(native)
    if (!rootByAlias || !rootByNative) throw new Error("项目根解析结果为空")
    expect(canonicalPath(rootByAlias)).toBe(canonicalPath(rootByNative))
  })
})

describe("工作区与显式覆盖", () => {
  afterEach(() => setProjectOverride(null))

  // 工作区假现场：父目录无仓库，两个子目录各自 git init
  const makeWorkspace = (prefix: string): string => {
    const ws = tempDir(prefix)
    for (const name of ["fe", "be"]) {
      const repo = join(ws, name)
      mkdirSync(repo, { recursive: true })
      execSync("git init -q", { cwd: repo })
    }
    return ws
  }

  it("父目录无仓库、子目录各有仓库时判定为工作区并给出候选", { timeout: 20000 }, () => {
    const ws = makeWorkspace("fxts-tk-ws-")
    mkdirSync(join(ws, "fe", ".tasks"), { recursive: true })

    const info = resolveProject(ws)
    expect(info.source).toBe("workspace")
    expect(info.gitRoot).toBeNull()
    const dirs = (info.workspace ?? []).map((repo) => repo.dir)
    expect(dirs).toHaveLength(2)
    expect(dirs.some((dir) => dir.endsWith("fe"))).toBe(true)
    expect(dirs.some((dir) => dir.endsWith("be"))).toBe(true)
    // 已存在任务区的候选标为已初始化
    expect(info.workspace?.find((repo) => repo.dir.endsWith("fe"))?.initialized).toBe(true)
    expect(info.workspace?.find((repo) => repo.dir.endsWith("be"))?.initialized).toBe(false)
  })

  it("父目录本身是仓库时不判定为工作区", { timeout: 20000 }, () => {
    const ws = makeWorkspace("fxts-tk-ws-repo-")
    execSync("git init -q", { cwd: ws })

    expect(resolveProject(ws).source).toBe("git")
  })

  it("--project 覆盖优先于一切推断", { timeout: 20000 }, () => {
    const ws = makeWorkspace("fxts-tk-ws-override-")
    setProjectOverride(join(ws, "fe"))

    const info = resolveProject(ws)
    expect(info.source).toBe("override")
    expect(info.root).toBe(join(ws, "fe"))
    expect(info.gitRoot).toBe(canonicalPath(resolve(join(ws, "fe"))))
  })

  it("工作区选仓：唯一脏仓命中并落到 override，全歧义则抛错", { timeout: 20000 }, () => {
    const ws = makeWorkspace("fxts-tk-ws-guard-")
    writeFileSync(join(ws, "fe", "x.txt"), "1\n")

    const picked = selectWritableProject(ws)
    expect(picked.basis).toBe("dirty")
    expect(picked.info.root).toBe(resolve(join(ws, "fe")))
    expect(resolveProject(ws).source).toBe("override")

    setProjectOverride(null)
    rmSync(join(ws, "fe", "x.txt"), { force: true })
    expect(() => selectWritableProject(ws)).toThrow(/多仓工作区/)
  })
})
