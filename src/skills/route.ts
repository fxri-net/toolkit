// 技能路由卡：从 SKILL.md 描述抽出「意图 / 范围 / 产物 / 唯一不覆盖」，供会话开始或写前浏览
// 只读参考：不改变技能加载机制，也不替 AI 判断该不该加载
import { listPackageSkills } from "./source"

// 单个技能的路由卡：字段取不到时为空串
export interface SkillRouteCard {
  name: string
  intent: string
  scope: string
  artifact: string
  exclude: string
}

// 取段：从「标签：」到下一个分号或句号为止
function segment(description: string, label: string): string {
  const match = new RegExp(`${label}：([^；。]+)`).exec(description)
  return match?.[1]?.trim() ?? ""
}

// 路由卡清单：按技能名升序；描述里一个维度都没有的条目不输出，避免空卡
export function buildSkillRoutes(): SkillRouteCard[] {
  return listPackageSkills()
    .map((skill) => {
      const description = skill.description ?? ""
      return {
        name: skill.name,
        intent: segment(description, "意图"),
        scope: segment(description, "范围"),
        artifact: segment(description, "产物"),
        exclude: segment(description, "唯一不覆盖"),
      }
    })
    .filter((card) => card.intent !== "" || card.scope !== "" || card.artifact !== "")
}

// 单行文案：缺省维度显示「—」，便于扫读
export function formatSkillRoute(card: SkillRouteCard): string {
  const show = (value: string) => (value === "" ? "—" : value)
  return `${card.name}：意图 ${show(card.intent)}；范围 ${show(card.scope)}；产物 ${show(card.artifact)}；不适用于 ${show(card.exclude)}`
}
