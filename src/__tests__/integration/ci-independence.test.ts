// CI 双平台独立性校验：两个平台各自完整执行全量门禁，不允许跨平台依赖产物或结果
import { existsSync, readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { checkCiIndependenceContent } from "../../../scripts/check-ci-independence.mjs"

const okGithub = `jobs:
  check:
    steps:
      - run: pnpm verify
`
const okGitlab = `test:
  script:
    - pnpm verify
pages:
  script:
    - echo pages
`

describe("CI 双平台独立性校验", () => {
  it("两个平台各自完整执行 pnpm verify 时通过，仓库当前配置也通过", () => {
    expect(checkCiIndependenceContent({ github: okGithub, gitlab: okGitlab })).toEqual([])
    const github = readFileSync(".github/workflows/ci.yml", "utf8")
    const gitlab = readFileSync(".gitlab-ci.yml", "utf8")
    expect(checkCiIndependenceContent({ github, gitlab })).toEqual([])
  })

  it("缺少完整全量或裁剪为子集时报错", () => {
    const problems = checkCiIndependenceContent({
      github: okGithub.replace("pnpm verify", "pnpm verify --tests-only"),
      gitlab: okGitlab.replace("test:\n  script:\n    - pnpm verify\n", "test:\n  script:\n    - echo skip\n"),
    })
    expect(problems.join("\n")).toContain("check job 未完整执行")
    expect(problems.join("\n")).toContain("test job 未完整执行")
  })

  it("出现跨平台引用时报错", () => {
    const problems = checkCiIndependenceContent({
      github: `${okGithub}# gitlab result reference\n`,
      gitlab: `${okGitlab}  # actions/download-artifact\n`,
    })
    expect(problems).toContain("GitHub Actions 工作流不得引用 GitLab 结果或产物")
    expect(problems).toContain("GitLab CI 工作流不得引用 GitHub Actions 产物")
  })

  it("跨平台差异测试子集与夜间三平台全量入口存在，子集文件均存在", () => {
    const github = readFileSync(".github/workflows/ci.yml", "utf8")
    expect(github).toContain("pnpm verify --tests-focused")
    const nightly = readFileSync(".github/workflows/nightly.yml", "utf8")
    expect(nightly).toContain("pnpm verify --tests-only")
    expect(nightly).toContain("windows-latest")
    expect(nightly).toContain("macos-15-intel")
    const verify = readFileSync("scripts/verify.mjs", "utf8")
    const block = /const PLATFORM_FOCUSED_TESTS = \[([\s\S]*?)\n\]/.exec(verify)?.[1] ?? ""
    const files = [...block.matchAll(/"(src\/__tests__\/[^"]+)"/g)].map((match) => match[1]!)
    expect(files.length).toBeGreaterThan(0)
    for (const file of files) expect(existsSync(file), file).toBe(true)
  })
})
