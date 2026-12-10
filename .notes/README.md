# 应用目录

本目录存放应用级配置、主题与可丢弃的索引。

```
.notes/
├─ settings.json     # 首次运行生成（已 gitignore）
├─ themes/           # 自定义主题，仅供颜色 token
├─ plugins/          # 预留
└─ index/notes.db    # SQLite 索引，可随时删除重建
```

## 主题

在 `themes/` 下新增 `<id>.css`，例如 `ocean.css`：

```css
/* @name: 海洋 */
[data-theme="ocean"] {
  --bg: #0b1220;
  /* ...只允许颜色 token... */
}
```

规则与 token 白名单见 [docs/build-doc/05-theming.md](../docs/build-doc/05-theming.md)。

## 索引

`index/notes.db` 不是数据源。删除后重启应用即可从 Vault 重建。
