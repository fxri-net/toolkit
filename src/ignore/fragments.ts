// 忽略片段登记：各写入指令按 owner 认领自己的片段，避免共用前缀时互相覆盖
// 新增片段只需在 IGNORE_FRAGMENTS 里加一条，并放在更宽前缀之前（按最长前缀优先匹配）
export const FRAGMENT_PREFIX = "# @fxri/toolkit"

export interface IgnoreFragment {
  owner: "task" | "docs"
  // 认领前缀：ownerOf 按登记顺序做最长前缀匹配
  marker: string
  // 写入 .gitignore 的片段注释行
  comment: string
}

export const DOCS_FRAGMENT: IgnoreFragment = {
  owner: "docs",
  marker: `${FRAGMENT_PREFIX} docs`,
  comment: `${FRAGMENT_PREFIX} docs 忽略片段（VitePress 运行态，不入库）`,
}

export const TASK_FRAGMENT: IgnoreFragment = {
  owner: "task",
  marker: FRAGMENT_PREFIX,
  comment: `${FRAGMENT_PREFIX} 忽略片段（运行时文件与个人本地配置，不入库）`,
}

// 第三方工具本机运行态目录的说明行：普通注释（不以认领前缀起始），只说明用途、不点名具体产品
// 同时决定「认领范围」与「渲染内容」，故与片段常量同处，避免多处各写一份字面量而漂移
export const THIRD_PARTY_RUNTIME_NOTE = "# 第三方工具的本机运行态目录（缓存、记忆等，仅本机有效，不入库）"

// 顺序即匹配优先级：更具体的 docs 片段必须排在通用任务区片段之前
export const IGNORE_FRAGMENTS: readonly IgnoreFragment[] = [DOCS_FRAGMENT, TASK_FRAGMENT]

// 认领行归属：返回登记的 owner；不属于任何已知片段返回 null
export function ownerOf(line: string): IgnoreFragment["owner"] | null {
  for (const fragment of IGNORE_FRAGMENTS) {
    if (line.startsWith(fragment.marker)) return fragment.owner
  }
  return null
}
