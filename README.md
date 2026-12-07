# DarkRea1.github.io
personal website test

入口： https://darkrea1.github.io

## test1

### test2

test3
$\lim$ test4

## 技术笔记

GitHub Pages 通过 Jekyll 生成笔记页。发布来源为 `main` 分支的 `/(root)`。

- 点击主页右上角的「编辑笔记」按钮，输入密码后选择「新建笔记」或打开已有文章。编辑器会为新笔记填写初始 Markdown 模板。填写文件名和 `title`，预览后点击「保存并发布」。
- 独立笔记页和首页阅读弹窗中的「编辑笔记」会就地打开当前文章。保存会提交到 `main`，下一次部署会更新笔记页和首页列表。
- 「导入本地 Markdown」可载入 UTF-8 文件，检查后用「保存并发布」提交。需要在文章中配图时，可以将图片放进 `assets/notes/`，在 Markdown 里使用站点根路径，例如 `![示意图](/assets/notes/diagram.png)`。
- 如果代码示例包含 Jekyll 的 Liquid 语法（例如双花括号），用 `{% raw %}` 和 `{% endraw %}` 包住整个代码块，以便原样显示。

## 主页编辑和播放设置

点击首页笔记会在阅读弹窗中打开。音乐播放器收在左侧，鼠标悬停或点击可打开。编辑者通过首页右上角的「编辑笔记」或「风格自定义」打开对应面板，输入编辑密码后，可以新建或修改 Markdown、设置背景色和背景图、维护播放列表。齿轮菜单的「主页内容」可编辑站点名称、简介、GitHub 链接和项目列表。个人简介和项目简介支持 Markdown，可在保存前预览。编辑草稿保留在当前页面，保存时会提交到 `main` 并触发 GitHub Pages 的下一次部署。主页会尝试自动随机播放。若浏览器拦截有声自动播放，会在首次点击后重试。播放器支持切歌、随机播放、单曲循环和列表循环。管理面板可以调整玻璃透明度、选择背景色、设置图片的显示方式、试听和调整曲目顺序，也可以恢复上次保存的背景和列表。背景和 BGM 可以选取仓库根目录以及 `assets/`、`images/`、`music/` 和 `audio/` 中已发布的图片和音频，或者使用 HTTPS 直链。上传的背景图和音频分别提交到 `assets/backgrounds/` 和 `assets/music/`，并可在当前弹窗预览。图片上限 8 MiB，音频上限 16 MiB。点击「保存背景和音乐」后，访客会在 GitHub Pages 部署完成时看到新设置。

### 首次启用编辑服务

1. 登录 Cloudflare，在仓库的 `worker/` 目录下运行 `npx wrangler login` 和 `npx wrangler deploy`，记下部署输出的 HTTPS 地址。
2. 在同一目录下执行 `npx wrangler secret put ADMIN_PASSWORD`，按提示输入自选的随机密码（至少 16 字符）。
3. 在 GitHub 创建一个细粒度个人访问令牌，只选择 `DarkRea1/DarkRea1.github.io`，赋予 `Contents: Read and write`。随后执行 `npx wrangler secret put GITHUB_TOKEN`，按提示输入该令牌。
4. 把 Worker 的 HTTPS 地址填入 `_config.yml` 中的 `editor_api_url`，提交到 `main`。重新部署后可以从首页解锁编辑。如果更换站点域名，也要更新 `worker/wrangler.toml` 中的 `SITE_ORIGIN` 并重新部署 Worker。

密码和令牌通过 Cloudflare Secrets 配置。编辑接口只允许指定站点跨域访问，并限制同一 IP 的编辑请求次数。文件保存带版本检查，避免覆盖其他地方刚提交的修改。GitHub 令牌过期后，在 Cloudflare 更新 `GITHUB_TOKEN` 即可。

如果主页提示「编辑服务尚未配置完成」，在 `worker/` 目录下运行 `npx wrangler@4 secret list`，确认线上 Worker 有 `ADMIN_PASSWORD` 和 `GITHUB_TOKEN`。编辑密码长度至少为 16 字符。

GitHub 请求失败时，可以在编辑弹窗查看上游状态，在 Worker 日志搜 `[editor-github]` 核对。上游 401 表示 GitHub 拒绝了令牌，上游 403 需核对仓库权限或限流。
