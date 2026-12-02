// 从任务档「影响范围」解析登记路径：- 文件：… / - 文档触达：…，顿号或逗号分隔；
// 去掉反引号、引号、行尾括注（如「（生成）」），只收含路径分隔符或点号的项
export function parseRegisteredPaths(content: string): string[] {
  const paths = new Set<string>()
  for (const line of content.replace(/\r\n?/g, "\n").split("\n")) {
    const matched = /^\s*-\s*(?:文件|文档触达)：(.*)$/.exec(line)
    if (!matched) continue
    for (const raw of (matched[1] ?? "").split(/[、,，]/)) {
      const path = raw
        .replace(/`/g, "")
        .replace(/[（(][^）)]*[）)]\s*$/g, "")
        .replace(/^["']|["']$/g, "")
        .trim()
        // 行尾句读符随中文书写出现（如登记行以「。」收尾），不属路径本身
        .replace(/[。；;]+$/g, "")
        .replace(/\\/g, "/")
      if (!path || /^(无|不涉及|—|-)$/.test(path)) continue
      if (!/[./]/.test(path)) continue
      paths.add(path)
    }
  }
  return [...paths]
}
