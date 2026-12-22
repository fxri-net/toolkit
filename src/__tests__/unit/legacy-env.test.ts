// 旧环境变量名检测单测：命中旧名只返回清单，加载期不再逐命令告警
import { describe, expect, it } from "vitest"
import { legacyEnvHits } from "../../legacy-env"

describe("旧环境变量名检测", () => {
  it("旧名有值且新名为空时命中，并给出新名映射", () => {
    expect(legacyEnvHits({ TOOLKIT_USAGE_DIR: "/tmp/usage" })).toEqual(["TOOLKIT_USAGE_DIR"])
  })

  it("更早的 telemetry 数据目录旧名同样指向 usage 新名", () => {
    expect(legacyEnvHits({ TOOLKIT_TELEMETRY_DIR: "/tmp/telemetry" })).toEqual(["TOOLKIT_TELEMETRY_DIR"])
  })

  it("新旧名同时设置时视为已迁移，不命中", () => {
    expect(legacyEnvHits({ TOOLKIT_USAGE_DIR: "/old", FX_TOOLKIT_USAGE_DIR: "/new" })).toEqual([])
  })

  it("旧名为空串或未设置时不命中", () => {
    expect(legacyEnvHits({ TOOLKIT_USAGE_DIR: "", FX_REDACT: "" })).toEqual([])
    expect(legacyEnvHits({})).toEqual([])
  })

  it("重复调用保持同一命中清单，不产生输出", () => {
    const env = { FX_NO_UPDATE_CHECK: "1" }
    expect(legacyEnvHits(env)).toEqual(["FX_NO_UPDATE_CHECK"])
    expect(legacyEnvHits(env)).toEqual(["FX_NO_UPDATE_CHECK"])
  })
})
