<script setup lang="ts">
// 只扩展默认主题：顶栏挂宽窄切换，首页有 heroAside 时挂右侧流程卡
import { computed } from "vue"
import DefaultTheme from "vitepress/theme"
import { useData } from "vitepress"
import HeroAside from "./components/HeroAside.vue"
import ResponsiveTables from "./components/ResponsiveTables.vue"
import WidthToggle from "./components/WidthToggle.vue"

const { frontmatter } = useData()

// 未配置 heroAside 时不提供插槽，hero 保持单栏，避免被误判为双栏
const hasHeroAside = computed(() => Boolean((frontmatter.value as { heroAside?: unknown }).heroAside))
</script>

<template>
  <DefaultTheme.Layout>
    <template #nav-bar-content-after>
      <WidthToggle />
    </template>
    <template v-if="hasHeroAside" #home-hero-image>
      <HeroAside />
    </template>
  </DefaultTheme.Layout>
  <ResponsiveTables />
</template>
