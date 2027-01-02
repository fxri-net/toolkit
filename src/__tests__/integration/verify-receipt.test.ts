// 验证凭证：面归属、惰性面、指纹与可复用判定；期望值直接调用真实实现，不复刻转换逻辑
import { join } from "node:path"
import { existsSync, readdirSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { isVersionOnlyPackageChange } from "../../../scripts/release-surface.mjs"
import {
  ciFetchHttpMessage,
  ciFetchedReceipt,
  ciQueryUrl,
  classifyAuditOutcome,
  classifyGithubRuns,
  classifyGitlabPipelines,
  collectEntries,
  entryDigest,
  evaluateFaces,
  evaluatePreflight,
  faceFingerprint,
  faceOf,
  isLazyPath,
  matchesCiCommit,
  normalizeForFingerprint,
  parseRemoteUrl,
  readCiReceipts,
  receiptUsable,
  recordCiReceipt,
  releaseDirtyPaths,
  selectCiReceipt,
  selectCiReceiptsByCandidates,
  stepsHash,
  writeReceipt,
} from "../../../scripts/verify-receipt.mjs"
import { tempDir } from "../helpers"

const toolchain = { node: "20.20.2", pnpm: "10.34.4" }
const platform = "win32-x64"

describe("验证凭证面归属", () => {
  it("按路径归入唯一面", () => {
    expect(faceOf("src/cli.ts")).toBe("code")
    expect(faceOf("scripts/verify.mjs")).toBe("code")
    expect(faceOf("docs/guide/start.md")).toBe("docs")
    expect(faceOf("skills/fxri-plan-task/SKILL.md")).toBe("skills")
    expect(faceOf("templates/rules/core.md")).toBe("templates")
    expect(faceOf("package.json")).toBe("deps")
    expect(faceOf(".changeset/a.md")).toBe("release")
    // 更新日志属版本产物（惰性面），不参与 docs 面指纹
    expect(faceOf("CHANGELOG.md")).toBe("release")
    expect(faceOf("docs/changelog.md")).toBe("release")
    expect(faceOf("docs/changelog/1.x.md")).toBe("release")
    expect(faceOf("src/__tests__/a.test.ts")).toBe("code")
  })

  it("任务区与无关文件不参与任何面", () => {
    expect(faceOf(".tasks/active/202612/a.md")).toBeNull()
    expect(faceOf("node_modules/x.js")).toBeNull()
  })

  it("识别验证惰性面", () => {
    expect(isLazyPath("package.json")).toBe(true)
    expect(isLazyPath("CHANGELOG.md")).toBe(true)
    expect(isLazyPath("docs/changelog.md")).toBe(true)
    expect(isLazyPath("docs/changelog/1.x.md")).toBe(true)
    expect(isLazyPath(".changeset/a.md")).toBe(true)
    expect(isLazyPath("src/cli.ts")).toBe(false)
  })

  it("镜像归档目录下的全部文件均归入 release 惰性面", () => {
    const dir = "docs/changelog"
    expect(existsSync(dir)).toBe(true)
    const files = readdirSync(dir).filter((name) => name.endsWith(".md"))
    expect(files.length).toBeGreaterThan(0)
    for (const name of files) {
      const rel = `${dir}/${name}`
      expect(faceOf(rel)).toBe("release")
      expect(isLazyPath(rel)).toBe(true)
    }
  })
})

describe("验证凭证指纹", () => {
  it("包元数据剔除版本号、保留依赖", () => {
    const before = normalizeForFingerprint("package.json", JSON.stringify({ version: "1.0.0", dependencies: { a: "1" } }))
    const after = normalizeForFingerprint("package.json", JSON.stringify({ version: "1.0.1", dependencies: { a: "1" } }))
    expect(before).toBe(after)
    const changed = normalizeForFingerprint("package.json", JSON.stringify({ version: "1.0.0", dependencies: { a: "2" } }))
    expect(changed).not.toBe(before)
  })

  it("版本变化不改变包元数据摘要，依赖变化会改变", () => {
    const base = { path: "package.json" }
    const a = entryDigest(base.path, JSON.stringify({ version: "1.0.0", dependencies: { a: "1" } }))
    const b = entryDigest(base.path, JSON.stringify({ version: "1.0.1", dependencies: { a: "1" } }))
    const c = entryDigest(base.path, JSON.stringify({ version: "1.0.0", dependencies: { a: "2" } }))
    expect(a).toBe(b)
    expect(a).not.toBe(c)
  })

  it("删除文件也改变摘要", () => {
    expect(entryDigest("src/a.ts", "x")).not.toBe(entryDigest("src/a.ts", null))
  })

  it("只收集面内路径并排序", () => {
    const entries = collectEntries({
      paths: ["src/b.ts", ".tasks/a.md", "src/a.ts"],
      readFile: () => "x",
    })
    expect(entries.map((entry) => entry.path)).toEqual(["src/a.ts", "src/b.ts"])
  })

  it("步骤清单只看稳定标识：口径文案不改变哈希，增删步骤会改变", () => {
    const base = [{ id: "unit-tests", label: "单元测试", args: ["run"] }]
    const relabeled = [{ id: "unit-tests", label: "单元测试（不含覆盖率）", args: ["run", "--coverage"] }]
    expect(stepsHash(base)).toBe(stepsHash(relabeled))
    // 同一 id 在多阶段重复出现时按集合去重，门禁与预检口径一致
    expect(stepsHash([...base, ...base])).toBe(stepsHash(base))
    expect(stepsHash([...base, { id: "build", label: "构建" }])).not.toBe(stepsHash(base))
  })

  it("内容或工具链变化改变面指纹，同输入稳定", () => {
    const entries = [{ path: "src/a.ts", digest: entryDigest("src/a.ts", "x") }]
    const first = faceFingerprint({ face: "code", entries, stepsHash: "h", toolchain, platform })
    expect(faceFingerprint({ face: "code", entries, stepsHash: "h", toolchain, platform })).toBe(first)
    const changed = [{ path: "src/a.ts", digest: entryDigest("src/a.ts", "y") }]
    expect(faceFingerprint({ face: "code", entries: changed, stepsHash: "h", toolchain, platform })).not.toBe(first)
    expect(faceFingerprint({ face: "code", entries, stepsHash: "h", toolchain: { ...toolchain, node: "22.0.0" }, platform })).not.toBe(first)
  })
})

describe("验证凭证可复用判定", () => {
  const fingerprint = "abc123"
  const receipt = {
    face: "code",
    fingerprint,
    result: "passed",
    platform,
    toolchain,
    at: new Date("2026-12-08T10:00:00Z").toISOString(),
  }
  const now = Date.parse("2026-12-08T12:00:00Z")

  it("通过且未超期时可复用", () => {
    expect(receiptUsable({ receipt, fingerprint, toolchain, platform, now })).toEqual({ ok: true, reason: "" })
  })

  it("指纹、平台、工具链、时间任一不符即不可复用", () => {
    expect(receiptUsable({ receipt, fingerprint: "other", toolchain, platform, now }).ok).toBe(false)
    expect(receiptUsable({ receipt, fingerprint, toolchain, platform: "linux-x64", now }).ok).toBe(false)
    expect(receiptUsable({ receipt, fingerprint, toolchain: { ...toolchain, pnpm: "9" }, platform, now }).ok).toBe(false)
    expect(receiptUsable({ receipt, fingerprint, toolchain, platform, now: now + 8 * 24 * 60 * 60 * 1000 }).ok).toBe(false)
  })

  it("未通过或缺失的凭证不可复用", () => {
    expect(receiptUsable({ receipt: { ...receipt, result: "failed" }, fingerprint, toolchain, platform, now }).ok).toBe(false)
    expect(receiptUsable({ receipt: null, fingerprint, toolchain, platform, now }).ok).toBe(false)
  })
})

describe("发版预检判定", () => {
  // 五面可复用即就绪；release 面不在要求内
  const usableFaces = new Map(
    ["deps", "code", "docs", "skills", "templates"].map((face) => [face, { usable: true, reason: "" }]),
  )

  it("五面凭证齐全即已就绪", () => {
    expect(evaluatePreflight({ faceState: usableFaces, ci: null })).toEqual({ ready: true, kind: "ready", missing: [] })
  })

  it("缺任意一面要求补验，release 面不影响", () => {
    const missingCode = new Map(usableFaces)
    missingCode.set("code", { usable: false, reason: "指纹不匹配" })
    expect(evaluatePreflight({ faceState: missingCode, ci: null })).toEqual({ ready: false, kind: "verify", missing: ["code"] })

    const lazyChanged = new Map(usableFaces)
    lazyChanged.set("release", { usable: false, reason: "指纹不匹配" })
    expect(evaluatePreflight({ faceState: lazyChanged, ci: null }).ready).toBe(true)
  })

  it("要求 CI 时 GitHub 与 GitLab 都必须 success", () => {
    expect(evaluatePreflight({ faceState: usableFaces, ci: [{ platform: "github", result: "success" }] })).toEqual({
      ready: false,
      kind: "ci",
      missing: ["gitlab"],
    })
    expect(
      evaluatePreflight({
        faceState: usableFaces,
        ci: [
          { platform: "github", result: "success" },
          { platform: "gitlab", result: "failed" },
        ],
      }).missing,
    ).toEqual(["gitlab"])
    expect(
      evaluatePreflight({
        faceState: usableFaces,
        ci: [
          { platform: "github", result: "success" },
          { platform: "gitlab", result: "success" },
        ],
      }).ready,
    ).toBe(true)
  })

  it("要求 CI 时 CI 双平台 success 即就绪，不要求本地五面凭证", () => {
    const missingFaces = new Map(
      ["deps", "code", "docs", "skills", "templates"].map((face) => [face, { usable: false, reason: "无凭证" }]),
    )
    expect(
      evaluatePreflight({
        faceState: missingFaces,
        ci: [
          { platform: "github", result: "success" },
          { platform: "gitlab", result: "success" },
        ],
      }),
    ).toEqual({ ready: true, kind: "ready", missing: [] })
  })

  it("要求 CI 时缺平台优先报需 CI，不因本地凭证齐全而就绪", () => {
    expect(evaluatePreflight({ faceState: usableFaces, ci: [] })).toEqual({
      ready: false,
      kind: "ci",
      missing: ["github", "gitlab"],
    })
  })

  it("CI 双平台 success 但工作区有未提交的非惰性改动时拒绝就绪", () => {
    expect(
      evaluatePreflight({
        faceState: usableFaces,
        ci: [
          { platform: "github", result: "success" },
          { platform: "gitlab", result: "success" },
        ],
        dirty: ["src/cli.ts"],
      }),
    ).toEqual({ ready: false, kind: "dirty", missing: ["src/cli.ts"] })
  })
})

describe("发版预检工作区脏检查", () => {
  it("惰性面与任务区 active 记录不阻断，其余未提交改动阻断", () => {
    expect(
      releaseDirtyPaths(
        [
          "package.json",
          "CHANGELOG.md",
          "docs/changelog.md",
          ".changeset/demo.md",
          ".toolkit/task/active/202612/a.md",
          ".tasks/active/202612/b.md",
          "src/cli.ts",
          "scripts/verify.mjs",
        ],
        { packageVersionOnly: true },
      ),
    ).toEqual(["src/cli.ts", "scripts/verify.mjs"])
  })

  it("package.json 非版本号变化默认阻断，仅显式确认版本-only 才放行", () => {
    expect(releaseDirtyPaths(["package.json"])).toEqual(["package.json"])
    expect(releaseDirtyPaths(["package.json"], { packageVersionOnly: false })).toEqual(["package.json"])
    expect(releaseDirtyPaths(["package.json"], { packageVersionOnly: true })).toEqual([])
  })

  it("package.json 仅版本号变化算惰性，依赖变化不算", () => {
    const before = JSON.stringify({ version: "1.0.0", dependencies: { a: "1" } })
    expect(isVersionOnlyPackageChange(before, JSON.stringify({ version: "1.0.1", dependencies: { a: "1" } }))).toBe(true)
    expect(isVersionOnlyPackageChange(before, JSON.stringify({ version: "1.0.1", dependencies: { a: "2" } }))).toBe(false)
    expect(isVersionOnlyPackageChange(null, before)).toBe(false)
  })
})

describe("CI 凭证提交绑定", () => {
  const full = "559ee5ded1552068d4b94764299eeb4c76920374"

  it("同提交或至少 7 位前缀可匹配", () => {
    expect(matchesCiCommit(full, full)).toBe(true)
    expect(matchesCiCommit("559ee5d", full)).toBe(true)
    expect(matchesCiCommit(full, "559ee5d")).toBe(true)
  })

  it("旧提交不匹配", () => {
    expect(matchesCiCommit("cd8e63e", full)).toBe(false)
    expect(matchesCiCommit("cd8e63ea1b0c4d8f9e7a6b5c4d3e2f1a0b9c8d7e", full)).toBe(false)
  })

  it("缺失或过短前缀不匹配", () => {
    expect(matchesCiCommit("", full)).toBe(false)
    expect(matchesCiCommit(undefined, full)).toBe(false)
    expect(matchesCiCommit("559ee", full)).toBe(false)
  })
})

describe("CI 凭证选择", () => {
  const full = "559ee5ded1552068d4b94764299eeb4c76920374"
  const receipts = [
    { platform: "github", commit: full, result: "success", at: "2026-12-14T10:00:00Z" },
    { platform: "github", commit: full, result: "failed", at: "2026-12-14T12:00:00Z" },
    { platform: "github", commit: "cd8e63e", result: "success", at: "2026-12-14T13:00:00Z" },
  ]

  it("同平台多个凭证取匹配目标提交的最新一份", () => {
    expect(selectCiReceipt(receipts, "github", full)?.result).toBe("failed")
  })

  it("无匹配返回 null", () => {
    expect(selectCiReceipt(receipts, "github", "b8ac8d3")).toBeNull()
  })

  it("平台缺失返回 null", () => {
    expect(selectCiReceipt(receipts, "gitlab", full)).toBeNull()
  })
})

describe("CI 凭证候选提交继承", () => {
  const head = "b8ac8d3a1b0c4d8f9e7a6b5c4d3e2f1a0b9c8d7e"
  const code = "559ee5ded1552068d4b94764299eeb4c76920374"

  it("HEAD 有凭证时优先 HEAD，HEAD 无凭证时回退到仅差惰性面的代码提交", () => {
    const baseReceipts = [{ platform: "github", commit: code, result: "success", at: "t1" }]
    expect(selectCiReceiptsByCandidates(baseReceipts, [head, code]).commit).toBe(code)
    const headReceipts = [{ platform: "github", commit: head, result: "success", at: "t2" }]
    expect(selectCiReceiptsByCandidates(headReceipts, [head, code]).commit).toBe(head)
  })

  it("全部候选无凭证时返回首个候选与空凭证", () => {
    expect(selectCiReceiptsByCandidates([], [head, code])).toEqual({ commit: head, receipts: [] })
  })
})

describe("CI 凭证读写", () => {
  it("按平台记录并可读回，同平台新结论覆盖旧结论", () => {
    const root = tempDir()
    const cacheRoot = join(root, ".toolkit", "cache")
    recordCiReceipt(cacheRoot, { platform: "github", commit: "abc", result: "failed", at: "t1" })
    recordCiReceipt(cacheRoot, { platform: "gitlab", commit: "abc", result: "success", at: "t1" })
    expect(readCiReceipts(cacheRoot).map((entry) => entry.platform).sort()).toEqual(["github", "gitlab"])

    recordCiReceipt(cacheRoot, { platform: "github", commit: "def", result: "success", at: "t2" })
    const github = readCiReceipts(cacheRoot).find((entry) => entry.platform === "github")
    expect(github?.result).toBe("success")
    expect(github?.commit).toBe("def")
  })
})

describe("验证凭证读写", () => {
  it("写入通过凭证后可复用，失败凭证不可复用", () => {
    const root = tempDir()
    const cacheRoot = join(root, ".toolkit", "cache")
    const entries = [{ path: "src/a.ts", digest: entryDigest("src/a.ts", "x") }]
    const stepsByFace = new Map<string, object[]>([["code", [{ id: "unit-tests", label: "单元测试", args: [] }]]])
    const base = { entries, stepsByFace, toolchain, platform, cacheRoot }

    const missing = evaluateFaces({ ...base, reuse: true })
    expect(missing.get("code")?.usable).toBe(false)

    const fingerprint = missing.get("code")!.fingerprint
    writeReceipt(cacheRoot, { face: "code", fingerprint, result: "passed", platform, toolchain, at: new Date().toISOString() })
    expect(evaluateFaces({ ...base, reuse: true }).get("code")?.usable).toBe(true)

    writeReceipt(cacheRoot, { face: "code", fingerprint, result: "failed", platform, toolchain, at: new Date().toISOString() })
    expect(evaluateFaces({ ...base, reuse: true }).get("code")?.usable).toBe(false)
  })
})

describe("CI 按提交查询", () => {
  const commit = "559ee5ded1552068d4b94764299eeb4c76920374"

  it("远端解析支持 https、端口与 scp 形态", () => {
    expect(parseRemoteUrl("https://github.com/fxri-net/toolkit.git")).toEqual({ host: "github.com", path: "fxri-net/toolkit" })
    expect(parseRemoteUrl("https://git.fxy.ink:444/fxri/develop/0001.base/toolkit.git")).toEqual({
      host: "git.fxy.ink",
      path: "fxri/develop/0001.base/toolkit",
    })
    expect(parseRemoteUrl("git@github.com:fxri-net/toolkit.git")).toEqual({ host: "github.com", path: "fxri-net/toolkit" })
    expect(parseRemoteUrl("")).toBeNull()
    expect(parseRemoteUrl("not-a-remote")).toBeNull()
  })

  it("查询地址按平台与主机推导 API 入口", () => {
    expect(ciQueryUrl({ platform: "github", host: "github.com", path: "fxri-net/toolkit", commit })).toBe(
      `https://api.github.com/repos/fxri-net/toolkit/actions/runs?head_sha=${commit}&per_page=1`,
    )
    expect(ciQueryUrl({ platform: "github", host: "git.example.com", path: "a/b", commit })).toBe(
      `https://git.example.com/api/v3/repos/a/b/actions/runs?head_sha=${commit}&per_page=1`,
    )
    expect(ciQueryUrl({ platform: "gitlab", host: "git.fxy.ink", path: "fxri/develop/0001.base/toolkit", commit })).toBe(
      `https://git.fxy.ink/api/v4/projects/${encodeURIComponent("fxri/develop/0001.base/toolkit")}/pipelines?sha=${commit}&per_page=1`,
    )
  })

  it("GitHub 运行结论覆盖通过、运行中、失败与缺失四态", () => {
    const runs = (status: string, conclusion: string | null) => ({
      workflow_runs: [{ head_sha: commit, status, conclusion }],
    })
    expect(classifyGithubRuns(runs("completed", "success"), commit).result).toBe("success")
    expect(classifyGithubRuns(runs("in_progress", null), commit).result).toBe("running")
    expect(classifyGithubRuns(runs("completed", "failure"), commit).result).toBe("failed")
    expect(classifyGithubRuns({ workflow_runs: [] }, commit).result).toBe("missing")
    expect(classifyGithubRuns({ workflow_runs: [{ head_sha: "cd8e63e", status: "completed", conclusion: "success" }] }, commit).result).toBe("missing")
  })

  it("GitLab 流水线结论覆盖通过、运行中、失败与缺失四态", () => {
    const pipelines = (status: string) => [{ sha: commit, status }]
    expect(classifyGitlabPipelines(pipelines("success"), commit).result).toBe("success")
    expect(classifyGitlabPipelines(pipelines("pending"), commit).result).toBe("running")
    expect(classifyGitlabPipelines(pipelines("failed"), commit).result).toBe("failed")
    expect(classifyGitlabPipelines([], commit).result).toBe("missing")
  })

  it("查询失败给出可照做的手工兜底提示", () => {
    expect(ciFetchHttpMessage(401)).toContain("artifact")
    expect(ciFetchHttpMessage(403)).toContain("--record")
    expect(ciFetchHttpMessage(404)).toContain("--project")
    expect(ciFetchHttpMessage(429)).toContain("稍后重试")
  })

  it("查询通过的凭证与手工记录同格式", () => {
    const receipt = ciFetchedReceipt({ platform: "github", commit, at: "2027-01-02T00:00:00Z" })
    expect(receipt).toEqual({ platform: "github", commit, result: "success", at: "2027-01-02T00:00:00Z" })
  })
})

describe("依赖审计结果分类", () => {
  it("退出码 0 判通过", () => {
    expect(classifyAuditOutcome({ status: 0, output: "" })).toBe("passed")
  })

  it("漏洞输出判存在漏洞", () => {
    expect(classifyAuditOutcome({ status: 1, output: "2 high\nSeverity: 2 high\njs-yaml" })).toBe("vulnerable")
  })

  it("网络不可达判环境失败", () => {
    expect(classifyAuditOutcome({ status: 1, output: "ERR_PNPM_AUDIT_ENDPOINT_NOT_EXISTS" })).toBe("network")
    expect(classifyAuditOutcome({ status: 1, output: "getaddrinfo ENOTFOUND registry.npmjs.org" })).toBe("network")
    expect(classifyAuditOutcome({ status: 1, output: "fetch failed" })).toBe("network")
  })
})
