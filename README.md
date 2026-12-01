# DarkRea1.github.io
personal website test

入口： https://darkrea1.github.io

## test1

### test2

test3
$\lim$ test4

## 技术笔记

GitHub Pages 通过 Jekyll 生成笔记页。发布来源为 `main` 分支的 `/(root)`。

- 新建笔记时，从主页进入 GitHub 编辑器，在 `_notes/` 下保存一个 `.md` 文件。参考首页的模板，在文件开头填写 `title`，正文用 Markdown 编写。
- 修改笔记时，在阅读页点击「在 GitHub 编辑原文」。提交合入 `main` 后，下一次部署会更新笔记页和首页列表。
- 需要配图时，可以将图片放进 `assets/notes/`，在 Markdown 里使用站点根路径，例如 `![示意图](/assets/notes/diagram.png)`。
- 如果代码示例包含 Jekyll 的 Liquid 语法（例如双花括号），用 `{% raw %}` 和 `{% endraw %}` 包住整个代码块，以便原样显示。
