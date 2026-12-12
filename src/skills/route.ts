// 技能路由卡：从 SKILL.md 抽「能力首句 + 触发词 + 不用于」，供会话开始或写前浏览
// 只读参考：不改变技能加载机制，也不替 AI 判断该不该加载
import { join } from "node:path"
import { readTextFile } from "../read-text"
import { firstSentence, stripMarkdownInline } from "../text-line"
import { listPackageSkills } from "./source"
import { readSkillFrontmatterListFromContent } from "./source/metadata"

// 单个技能的路由卡：取不到的字段为空串或空数组
export interface SkillRouteCard {
  name: string
  summary: string
  triggers: string[]
  exclude: string
}

// 相邻域：取边界标记到句号为止的内容，兼容各技能自己的写法
function excludeOf(description: string): string {
  return /(?:不适用于|不归本技能|不属于本技能|不用于)[：:]([^。]*)/.exec(description)?.[1]?.trim() ?? ""
}

// 路由卡清单：按技能名升序；首句能力为空的条目不输出，避免空卡
export function buildSkillRoutes(): SkillRouteCard[] {
  return listPackageSkills()
    .map((skill) => {
      const description = skill.description ?? ""
      const triggers = readSkillFrontmatterListFromContent(readTextFile(join(skill.dir, "SKILL.md")), "triggers")
      return {
        name: skill.name,
        summary: firstSentence(stripMarkdownInline(description)).replace(/[。！？!?]$/, ""),
        triggers,
        exclude: excludeOf(description),
      }
    })
    .filter((card) => card.summary !== "")
}

// 单行文案：缺省字段显示「—」，便于扫读
export function formatSkillRoute(card: SkillRouteCard): string {
  const show = (value: string) => (value === "" ? "—" : value)
  const triggers = card.triggers.length > 0 ? card.triggers.join("、") : "—"
  return `${card.name}：${show(card.summary)}；触发词 ${triggers}；不用于 ${show(card.exclude)}`
}
