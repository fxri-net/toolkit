---
"@fxri/toolkit": patch
---

- 新增：项目根解析收敛为唯一实现，git 工作树根由 `git rev-parse` 判定，`status` 输出 `project.root / source / gitRoot`
- 修改：任务区、`task.dir`、入口壳与规范载体统一以项目根为基准，子目录执行与仓库根一致
- 新增：多仓工作区按唯一信号自动选仓；`--project` 与 `FX_TOOLKIT_PROJECT` 显式指定项目根并优先于推断；项目层配置与 `trash` 先选仓，不再落到容器根
- 新增：`--workspace` 在起点下方递归发现项目并批量执行，单项目失败不中断；与 `--project` 互斥
- 新增：递归发现把 `.git` 与项目标志目录视为叶子，跳过隐藏目录、`node_modules` 与目录符号链接，限深 6 层、上限 200
- 修改：`task check` 与 `upgrade` 增加项目产物与旧落点体检——分裂任务区、未声明子模块的嵌套仓库、调用目录与项目根不一致时的遗留产物，均只报不改并给出人工合并项
- 修复：项目面技能 install/status/uninstall 先选仓；`skill install --check --scope project` 在从未启用项目面技能的仓库不再误报核心技能缺失
- 清理：移除被选仓逻辑取代的 `assertWritableProject`
- 文档：新增「多目录与工作区」页，适用场景、操作手册、FAQ、首页卡片与一图看懂同步
