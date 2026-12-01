// 清单排序的纯逻辑：清单排序（C-70），供 check-order 与单测共用
// 参考序用码点/拼音比较，避免 locale 随环境漂移导致门禁抖动

// 概念分类的声明顺序，与概念页的分组顺序一致
export const CATEGORY_ORDER = ["engineering", "delivery", "safety", "collaboration", "distribution", "platform"]

// 中文名称的拼音比较器：Node 官方构建自带完整 ICU，四个 CI 作业使用同一版本
export const PINYIN_COLLATOR = new Intl.Collator("zh-Hans-CN-u-co-pinyin", { usage: "sort" })

/**
 * 名称按码点升序比较。
 * @param {string} a 前一个名称
 * @param {string} b 后一个名称
 * @return {number} 负数表示 a 应在前
 */
export function compareNames(a, b) {
  return a < b ? -1 : a > b ? 1 : 0
}

/**
 * 命令路径按分段比较：父路径自然排在子路径之前。
 * @param {string[]} a 前一个路径分段
 * @param {string[]} b 后一个路径分段
 * @return {number} 负数表示 a 应在前
 */
export function comparePath(a, b) {
  const length = Math.min(a.length, b.length)
  for (let i = 0; i < length; i += 1) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1
  }
  return a.length - b.length
}

/**
 * 校验命令注册表的顺序：域块按 DOMAIN_ORDER，域内按路径升序，未声明域的旧名分组按名称升序。
 * @param {string[]} paths 注册表命令路径
 * @param {string[]} domainOrder 域声明顺序
 * @return {string[]} 错误列表
 */
export function checkRegistryOrder(paths, domainOrder) {
  const errors = []
  const rankOf = (name) => {
    const index = domainOrder.indexOf(name)
    return index < 0 ? domainOrder.length : index
  }
  let previousRank = -1
  let previousTop = ""
  let previousPath = null
  for (const path of paths) {
    const segments = path.split(" ")
    const top = segments[0]
    const currentRank = rankOf(top)
    if (currentRank < previousRank) errors.push(`域块顺序错误：「${top}」不应出现在「${previousTop}」之后`)
    if (currentRank === domainOrder.length && currentRank === previousRank && previousTop && top < previousTop) {
      errors.push(`旧名分组顺序错误：「${top}」应在「${previousTop}」之前`)
    }
    if (top !== previousTop) previousPath = null
    if (previousPath && comparePath(previousPath, segments) > 0) {
      errors.push(`域内未按名称升序：「${path}」应排在「${previousPath.join(" ")}」之前`)
    }
    previousPath = segments
    previousTop = top
    previousRank = currentRank
  }
  return errors
}

/**
 * 校验一组值是否升序。
 * @template T
 * @param {T[]} values 待校验序列
 * @param {(a: T, b: T) => number} [compare] 比较器
 * @return {string[]} 错误列表
 */
export function checkAscending(values, compare = compareNames) {
  const errors = []
  for (let i = 1; i < values.length; i += 1) {
    if (compare(values[i - 1], values[i]) > 0) errors.push(`未按升序：「${values[i]}」应排在「${values[i - 1]}」之前`)
  }
  return errors
}

/**
 * 校验两处键序完全一致。
 * @param {string[]} actual 待校验顺序
 * @param {string[]} expected 期望顺序
 * @return {string[]} 错误列表
 */
export function checkSameOrder(actual, expected) {
  return JSON.stringify(actual) === JSON.stringify(expected) ? [] : ["两处键序不一致：应按同一顺序排列"]
}

/**
 * 校验概念目录顺序：分类按 CATEGORY_ORDER，分类内按名称拼音升序。
 * @param {Array<{id: string, name: string, category: string}>} concepts 概念条目
 * @param {{compare: (a: string, b: string) => number}} collator 名称比较器
 * @return {string[]} 错误列表
 */
export function checkConceptOrder(concepts, collator = PINYIN_COLLATOR) {
  const errors = []
  let previousRank = -1
  let previous = null
  for (const concept of concepts) {
    const currentRank = CATEGORY_ORDER.indexOf(concept.category)
    if (currentRank < 0) {
      errors.push(`未知分类：${concept.id}`)
      continue
    }
    if (currentRank < previousRank) errors.push(`分类顺序错误：${concept.id} 的分类不应排在更后分类之后`)
    if (previous && currentRank === previousRank && collator.compare(previous.name, concept.name) > 0) {
      errors.push(`分类内未按名称升序：「${concept.name}」应排在「${previous.name}」之前`)
    }
    previous = concept
    previousRank = currentRank
  }
  return errors
}
