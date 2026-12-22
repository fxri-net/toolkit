// JSON 紧凑格式：短数组、纯标量对象与单元素对象数组保持一行，嵌套结构多行
import { describe, expect, it } from "vitest"
import { formatJsonText, isCompactJsonText } from "../../json-format"

describe("JSON 紧凑格式", () => {
  it("短数组与纯标量对象保持一行", () => {
    const data = { docs: { nav: { itemFormat: "compact", pageSizeExclude: ["changelog.md", "changelog/", "concepts.md"] } } }
    const text = formatJsonText(data)
    expect(text).toContain('"pageSizeExclude": ["changelog.md", "changelog/", "concepts.md"]')
  })

  it("单元素对象数组不拆成三行", () => {
    const data = { steps: [{ title: "定类型", detail: "说明" }] }
    expect(formatJsonText(data)).toContain('"steps": [{ "title": "定类型", "detail": "说明" }]')
  })

  it("嵌套对象多行展开并可往返解析", () => {
    const data = { outer: { inner: { value: true }, list: ["a", "b"] }, empty: [] }
    const text = formatJsonText(data)
    expect(text).toContain('"outer": {')
    expect(text).toContain('"inner": {')
    expect(JSON.parse(text)).toEqual(data)
    expect(isCompactJsonText(text, data)).toBe(true)
  })

  it("已是紧凑格式时忽略换行差异", () => {
    const data = { list: ["a", "b"], count: 2 }
    const text = formatJsonText(data)
    expect(isCompactJsonText(text.replace(/\n/g, "\r\n"), data)).toBe(true)
  })

  it("空对象与单元素数组保持内联", () => {
    const text = formatJsonText({ empty: {}, single: ["x"] })
    expect(text).toContain('"empty": {}')
    expect(text).toContain('"single": ["x"]')
  })
})
