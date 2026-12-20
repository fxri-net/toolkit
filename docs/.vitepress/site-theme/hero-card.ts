// 站点自定义主题扩展：注册首页右侧卡片组件
import HeroCard from "../../components/HeroCard.vue"

export default (app: { component: (name: string, comp: unknown) => void }) => {
  app.component("FxHeroCard", HeroCard)
}
