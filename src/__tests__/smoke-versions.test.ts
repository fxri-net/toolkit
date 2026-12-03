// 本地矩阵版本发现：用 mock 的管理器输出验证解析与回退顺序，不依赖本机安装
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { discoverNodeVersions, NO_MANAGER_MESSAGE, parseNodeVersions } from "../../scripts/version-discovery.mjs"

// 只让指定命令成功并记录调用顺序，其余命令模拟未安装
function mockManagers(outputs: Record<string, string>) {
  const calls: string[] = []
  const run = (command: string) => {
    calls.push(command)
    return command in outputs ? { ok: true, output: outputs[command] ?? "" } : { ok: false, output: "" }
  }
  return { calls, run }
}

// 目录回退用例的默认读取：读不到即视为该管理器没有安装目录
function missingDirs() {
  return () => {
    throw new Error("ENOENT")
  }
}

describe("parseNodeVersions", () => {
  it("兼容 v 前缀、裸版本号、空行与重复项", () => {
    const text = "\n  v18.17.0\r\n\n18.20.8\n  v18.17.0 \n  * 22.23.5 default\n"
    expect(parseNodeVersions(text)).toEqual(["18.17.0", "18.20.8", "22.23.5"])
  })
})

describe("discoverNodeVersions", () => {
  it("解析 fnm list 输出并按版本升序排列", () => {
    const { run } = mockManagers({ fnm: "* v22.23.5 default\n* v18.17.0\n* v20.11.0\n" })
    const result = discoverNodeVersions({ run, readDir: missingDirs(), env: {}, home: "/none", platform: "linux" })
    expect(result).toEqual({ versions: ["18.17.0", "20.11.0", "22.23.5"], source: "fnm list" })
  })

  it("fnm 不可用时按顺序回退 nvm list 并解析裸版本号", () => {
    const { calls, run } = mockManagers({ nvm: "  * 18.20.8 (Currently using 64-bit executable)\n    22.23.5\n" })
    const result = discoverNodeVersions({ run, readDir: missingDirs(), env: {}, home: "/none", platform: "win32" })
    expect(result).toEqual({ versions: ["18.20.8", "22.23.5"], source: "nvm list" })
    expect(calls).toEqual(["fnm", "nvm"])
  })

  it("解析 volta list node 的 node@ 前缀", () => {
    const { calls, run } = mockManagers({ volta: "⚡️ Node runtimes:\n   node@18.17.0\n   node@24.22.3 (default)\n" })
    const result = discoverNodeVersions({ run, readDir: missingDirs(), env: {}, home: "/none", platform: "linux" })
    expect(result).toEqual({ versions: ["18.17.0", "24.22.3"], source: "volta list node" })
    expect(calls).toEqual(["fnm", "nvm", "volta"])
  })

  it("解析 asdf list nodejs 的裸版本号", () => {
    const { calls, run } = mockManagers({ asdf: "  18.17.0\n  26.13.1\n" })
    const result = discoverNodeVersions({ run, readDir: missingDirs(), env: {}, home: "/none", platform: "linux" })
    expect(result).toEqual({ versions: ["18.17.0", "26.13.1"], source: "asdf list nodejs" })
    expect(calls).toEqual(["fnm", "nvm", "volta", "asdf"])
  })

  it("管理器命令都不可用时回退常见安装目录", () => {
    const { run } = mockManagers({})
    const readDir = (dir: string) => {
      if (dir === join("/home/tester", ".fnm", "node-versions")) return ["v18.17.0", "v22.23.5"]
      throw new Error("ENOENT")
    }
    const result = discoverNodeVersions({ run, readDir, env: {}, home: "/home/tester", platform: "linux" })
    expect(result).toEqual({ versions: ["18.17.0", "22.23.5"], source: "fnm 版本目录" })
  })

  it("命令与目录都不可用时明确提示未发现管理器", () => {
    const { calls, run } = mockManagers({})
    const result = discoverNodeVersions({ run, readDir: missingDirs(), env: {}, home: "/none", platform: "linux" })
    expect(result).toEqual({ versions: [], source: "" })
    expect(calls).toEqual(["fnm", "nvm", "volta", "asdf"])
    expect(NO_MANAGER_MESSAGE).toBe("未发现可用 Node 版本管理器")
  })
})
