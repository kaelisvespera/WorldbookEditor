# 世界书管理器

适配 TauriTavern 2.5.1。署名为 **conniegarde8 / kaelisvespera**。原版由 conniegarde8 发布，kaelisvespera 维护此 fork。[上游仓库](https://github.com/conniegarde8/WorldbookEditor)

## 安装

打开 TT 的「扩展 → 安装扩展」，粘贴以下地址。安装后，在聊天输入框旁的菜单中打开「世界书」。

```text
https://github.com/kaelisvespera/WorldbookEditor.git
```

已安装原版时，先备份原版插件目录和世界书，再切换到 fork。若 TT 提示扩展同名，先在「管理扩展」移除原版扩展，再安装 fork。插件沿用原版的分组、备注和标签设置。[TT 2.5.1 扩展安装说明](https://github.com/Darkatse/TauriTavern/blob/v2.5.1/docs/CurrentState/ThirdPartyExtensions.md)

## 版本更新说明

也可以在插件「更多操作 → 版本更新说明」查看最近两版。

### 2.5.1

- 世界书编辑等待 TT 确认写入。切书和关闭面板会保存当前编辑，写入失败后可重试。
- 修复角色主要世界书和聊天绑定。全局绑定按完整书名匹配，支持包含逗号的书名。
- 重命名时同步主要、辅助、全局、用户画像和当前聊天绑定，并保留插件内的分组、备注和标签。
- 切书时取消旧书排队的 Token 计数。管理页直接读取 TT 的角色摘要，减少逐张加载角色卡的请求。条目排序和编辑减少重复计算。

### 2.5.0

- 上游版包含世界书编辑、绑定管理、分组、筛选和导入导出。
- 条目列表支持虚拟滚动和后台 Token 计数。
