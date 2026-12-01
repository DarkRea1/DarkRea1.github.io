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

## 主页编辑和播放设置

访客可以阅读笔记和播放已配置的音乐。编辑者展开首页的「管理主页」，输入编辑密码后，可以新建或修改 Markdown、设置背景色和背景图、维护播放列表。编辑草稿保留在当前页面，保存时会提交到 `main` 并触发 GitHub Pages 的下一次部署。播放由访客手动启动。背景图和音频可使用 HTTPS 直链，也可以把自己的媒体文件放入仓库的 `assets/`，填写相应的站内路径。

### 首次启用编辑服务

1. 登录 Cloudflare，在仓库的 `worker/` 目录下运行 `npx wrangler login` 和 `npx wrangler deploy`，记下部署输出的 HTTPS 地址。
2. 在同一目录下执行 `npx wrangler secret put ADMIN_PASSWORD`，按提示输入自选的随机密码（至少 16 字符）。
3. 在 GitHub 创建一个细粒度个人访问令牌，只选择 `DarkRea1/DarkRea1.github.io`，赋予 `Contents: Read and write`。随后执行 `npx wrangler secret put GITHUB_TOKEN`，按提示输入该令牌。
4. 把 Worker 的 HTTPS 地址填入 `_config.yml` 中的 `editor_api_url`，提交到 `main`。重新部署后可以从首页解锁编辑。如果更换站点域名，也要更新 `worker/wrangler.toml` 中的 `SITE_ORIGIN` 并重新部署 Worker。

密码和令牌通过 Cloudflare Secrets 配置。编辑接口只允许指定站点跨域访问，并限制同一 IP 的编辑请求次数。文件保存带版本检查，避免覆盖其他地方刚提交的修改。GitHub 令牌过期后，在 Cloudflare 更新 `GITHUB_TOKEN` 即可。
