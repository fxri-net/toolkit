<script setup lang="ts">
// 首页 hero 右侧流程卡：内容来自首页 frontmatter 的 heroAside，未配置时不渲染
// 只依赖 vitepress，不直接导入 vue
import { useData } from "vitepress"

const { frontmatter } = useData()
</script>

<template>
  <div
    v-if="Array.isArray(frontmatter.heroAside?.steps) && frontmatter.heroAside.steps.length"
    class="fx-hero-aside"
  >
    <p v-if="frontmatter.heroAside.title" class="fx-hero-aside-title">{{ frontmatter.heroAside.title }}</p>
    <ol class="fx-hero-aside-steps">
      <li v-for="(step, index) in frontmatter.heroAside.steps" :key="index" class="fx-hero-aside-step">
        <span class="fx-hero-aside-index">{{ Number(index) + 1 }}</span>
        <span class="fx-hero-aside-text">{{ step.text }}</span>
        <span v-if="step.role" class="fx-hero-aside-role">{{ step.role }}</span>
      </li>
    </ol>
    <p v-if="frontmatter.heroAside.note" class="fx-hero-aside-note">{{ frontmatter.heroAside.note }}</p>
  </div>
</template>

<style scoped>
.fx-hero-aside {
  width: 100%;
  padding: 20px 22px;
  border: 1px solid var(--fx-border, var(--vp-c-divider));
  border-radius: 16px;
  background-color: var(--fx-bg-alt, var(--vp-c-bg-alt));
  box-shadow: 0 10px 30px var(--fx-shadow, rgba(29, 33, 41, 0.08));
}

.fx-hero-aside-title {
  margin: 0 0 16px;
  font-size: 13px;
  font-weight: 600;
  color: var(--vp-c-text-2);
  letter-spacing: 0.02em;
}

.fx-hero-aside-steps {
  display: flex;
  flex-direction: column;
  gap: 14px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.fx-hero-aside-step {
  position: relative;
  display: grid;
  grid-template-columns: 24px 1fr auto;
  align-items: center;
  column-gap: 10px;
}

/* 步骤之间的竖线连接，最后一步不画 */
.fx-hero-aside-step:not(:last-child)::after {
  position: absolute;
  top: 26px;
  bottom: -14px;
  left: 11px;
  width: 1px;
  background-color: var(--fx-border, var(--vp-c-divider));
  content: "";
}

.fx-hero-aside-index {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  font-size: 12px;
  font-weight: 600;
  color: var(--fx-accent, var(--vp-c-brand-1));
  background-color: var(--fx-accent-soft, var(--vp-c-brand-soft));
}

.fx-hero-aside-text {
  font-size: 14px;
  line-height: 20px;
  color: var(--vp-c-text-1);
}

/* 末步强调：完成态 */
.fx-hero-aside-step:last-child .fx-hero-aside-text {
  font-weight: 600;
}

.fx-hero-aside-role {
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 12px;
  line-height: 18px;
  color: var(--vp-c-text-2);
  background-color: var(--vp-c-bg-soft, var(--vp-c-bg-alt));
  white-space: nowrap;
}

.fx-hero-aside-note {
  margin: 16px 0 0;
  padding-top: 12px;
  border-top: 1px dashed var(--fx-border, var(--vp-c-divider));
  font-size: 12px;
  color: var(--vp-c-text-3);
}

/* 极窄屏：角色标签另起一行，序号保持顶部对齐，正文不再被标签挤压 */
@media (max-width: 480px) {
  .fx-hero-aside {
    padding: 16px;
  }

  .fx-hero-aside-step {
    grid-template-columns: 24px 1fr;
    row-gap: 4px;
    align-items: start;
  }

  .fx-hero-aside-role {
    grid-column: 2;
    justify-self: start;
  }
}
</style>
