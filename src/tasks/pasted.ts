// 已贴正文归一：CRLF → LF、去行尾空白、去首尾空行；只容忍排版差异，不改变内容
export function normalizePasted(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/, ""))
    .join("\n")
    .replace(/^\n+/, "")
    .replace(/\n+$/, "")
}
