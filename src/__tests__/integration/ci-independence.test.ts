// CI 双平台独立性校验：两个平台各自在每次推送执行完整门禁，不允许跨平台依赖产物或结果
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { checkCiIndependenceContent } from "../../../scripts/check-ci-independence.mjs"

// 合规的 GitHub 样例：check 完整门禁、windows/macos 全量测试、聚合凭证覆盖全部质量门作业
const okGithub = `jobs:
  check:
    steps:
      - run: pnpm verify
  windows:
    steps:
      - run: pnpm verify --tests-only
  macos:
    steps:
      - run: pnpm verify --tests-only
  ci-gate:
    needs: [check, windows, macos]
    steps:
      - run: printf '{"platform":"github","commit":"%s","result":"%s"}' "$COMMIT" "$RESULT" > .toolkit/cache/verify/ci/github.json
`
const okGitlab = `test:
  script:
    - pnpm verify
pages:
  script:
    - echo pages
`

// 读取仓库当前全部 GitHub 工作流文本，供独立性与禁定时补全量校验使用
function readWorkflows() {
  const dir = ".github/workflows"
  return readdirSync(dir)
    .filter((name) => /\.ya?ml$/i.test(name))
    .map((name) => ({ name, content: readFileSync(join(dir, name), "utf8") }))
}

describe("CI 双平台独立性校验", () => {
  it("两个平台各自完整执行 pnpm verify 时通过，仓库当前配置也通过", () => {
    expect(checkCiIndependenceContent({ github: okGithub, gitlab: okGitlab })).toEqual([])
    const github = readFileSync(".github/workflows/ci.yml", "utf8")
    const gitlab = readFileSync(".gitlab-ci.yml", "utf8")
    expect(checkCiIndependenceContent({ github, gitlab, workflows: readWorkflows() })).toEqual([])
  })

  it("缺少完整全量或裁剪为子集时报错", () => {
    const problems = checkCiIndependenceContent({
      github: okGithub.replace("pnpm verify", "pnpm verify --tests-only"),
      gitlab: okGitlab.replace("test:\n  script:\n    - pnpm verify\n", "test:\n  script:\n    - echo skip\n"),
    })
    expect(problems.join("\n")).toContain("check job 未完整执行")
    expect(problems.join("\n")).toContain("test job 未完整执行")
    const subset = checkCiIndependenceContent({
      github: okGithub.replace("run: pnpm verify --tests-only", "run: pnpm verify --tests-focused"),
      gitlab: okGitlab,
    })
    expect(subset.join("\n")).toContain("windows job 未执行完整测试")
  })

  it("出现跨平台引用时报错", () => {
    const problems = checkCiIndependenceContent({
      github: `${okGithub}# gitlab result reference\n`,
      gitlab: `${okGitlab}  # actions/download-artifact\n`,
    })
    expect(problems).toContain("GitHub Actions 工作流不得引用 GitLab 结果或产物")
    expect(problems).toContain("GitLab CI 工作流不得引用 GitHub Actions 产物")
  })

  it("定时测试工作流、子集裁剪与凭证不走聚合作业时报错", () => {
    const scheduled = checkCiIndependenceContent({
      github: okGithub,
      gitlab: okGitlab,
      workflows: [
        {
          name: "nightly.yml",
          content: 'on:\n  schedule:\n    - cron: "30 18 * * *"\njobs:\n  full-tests:\n    steps:\n      - run: pnpm verify --tests-only\n',
        },
      ],
    })
    expect(scheduled.join("\n")).toContain("nightly.yml 不得用定时任务补跑测试")

    const checkReceipt = checkCiIndependenceContent({
      github: okGithub.replace(
        "      - run: pnpm verify\n",
        '      - run: pnpm verify\n      - run: printf \'{"platform":"github"}\' > .toolkit/cache/verify/ci/github.json\n',
      ),
      gitlab: okGitlab,
    })
    expect(checkReceipt.join("\n")).toContain("check job 不得单独写平台凭证")
    expect(checkReceipt.join("\n")).toContain("只允许一个聚合凭证作业")

    const missingNeeds = checkCiIndependenceContent({
      github: okGithub.replace("needs: [check, windows, macos]", "needs: [check]"),
      gitlab: okGitlab,
    })
    expect(missingNeeds.join("\n")).toContain("凭证作业 ci-gate 的 needs 未覆盖 windows")
  })

  it("每次推送在三个平台执行完整测试矩阵，仓库无夜间测试工作流", () => {
    const github = readFileSync(".github/workflows/ci.yml", "utf8")
    expect(github).not.toContain("--tests-focused")
    expect(github.match(/pnpm verify --tests-only/g)?.length ?? 0).toBeGreaterThanOrEqual(2)
    expect(github).toContain("needs: [check, pack, node18, windows, macos, node24]")
    const names = readWorkflows().map((workflow) => workflow.name)
    expect(names).not.toContain("nightly.yml")
  })
})
