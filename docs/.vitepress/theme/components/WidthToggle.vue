<script setup lang="ts">
// 整站宽窄切换：默认宽屏（可在 themeConfig.fxri.defaultWidth 改为 standard）
import { computed, onMounted, ref } from "vue"
import { useData } from "vitepress"

const STORAGE_KEY = "fxri-site-width"

const { theme } = useData()
// 站点默认宽度：未配置时按推荐值宽屏
const defaultStandard = computed(() => {
  const fxri = (theme.value as { fxri?: { defaultWidth?: "wide" | "standard" } }).fxri
  return fxri?.defaultWidth === "standard"
})

// 当前是否标准模式；本地已保存的用户选择优先于站点默认
const standard = ref(false)

// 同步根元素类，公共段据此切换整站框架宽度
function apply(value: boolean): void {
  standard.value = value
  document.documentElement.classList.toggle("fx-standard", value)
}

onMounted(() => {
  const stored = window.localStorage.getItem(STORAGE_KEY)
  apply(stored ? stored === "standard" : defaultStandard.value)
})

function toggleWidth(): void {
  const next = !standard.value
  apply(next)
  window.localStorage.setItem(STORAGE_KEY, next ? "standard" : "wide")
}
</script>

<template>
  <div class="fx-width-switch">
    <button
      class="fx-width-switch-track"
      type="button"
      role="switch"
      :aria-checked="!standard"
      :aria-label="standard ? '切换到宽屏' : '切换到标准'"
      :title="standard ? '切换到宽屏' : '切换到标准'"
      @click="toggleWidth"
    >
      <span class="fx-width-switch-text">{{ standard ? "标准" : "宽屏" }}</span>
      <span class="fx-width-switch-knob" />
    </button>
  </div>
</template>

<style scoped>
/* 左侧竖线与外观按钮右侧的竖线一起把开关隔离出来 */
.fx-width-switch {
  display: inline-flex;
  align-items: center;
  height: 24px;
  margin-right: 8px;
  padding-left: 16px;
  border-left: 1px solid var(--vp-c-divider);
}

/* 文字内置的滑杆开关：宽屏用浅品牌底，标准用中性底，保持低饱和 */
/* 全部状态瞬时生效：底色、文字与滑杆都不做过渡，避免切换到标准模式时残留宽屏观感 */
.fx-width-switch-track {
  position: relative;
  width: 64px;
  height: 24px;
  padding: 0;
  border: 1px solid var(--vp-c-divider);
  border-radius: 12px;
  color: var(--vp-c-text-2);
  background-color: var(--vp-c-bg-alt);
}

.fx-width-switch-track[aria-checked="true"] {
  border-color: transparent;
  color: var(--vp-c-brand-1);
  background-color: var(--vp-c-brand-soft);
}

.fx-width-switch-track:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
}

/* 文字随状态瞬时换边，避免出现「先宽屏后标准」的过渡动画 */
.fx-width-switch-text {
  position: absolute;
  top: 0;
  font-size: 12px;
  line-height: 22px;
  white-space: nowrap;
}

.fx-width-switch-track[aria-checked="true"] .fx-width-switch-text {
  left: 9px;
  right: 26px;
  text-align: left;
}

.fx-width-switch-track[aria-checked="false"] .fx-width-switch-text {
  left: 26px;
  right: 9px;
  text-align: right;
}

.fx-width-switch-knob {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background-color: var(--vp-c-neutral-inverse);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.16);
}

.fx-width-switch-track[aria-checked="true"] .fx-width-switch-knob {
  transform: translateX(40px);
}

/* 窄视口两种模式没有差异，隐藏入口 */
@media (max-width: 959px) {
  .fx-width-switch {
    display: none;
  }
}
</style>
