# ChatGPT Auth Exporter

把浏览器里已登录的 ChatGPT 会话，导出成 Codex 客户端能直接读取的 `auth.json`，跳过手机验证码流程。

纯本地 Chrome 扩展：不上传、不联网（只读取你自己的 ChatGPT 会话），无第三方依赖。

## 原理

Codex 启动时读取 `~/.codex/auth.json`。本插件做的事：

1. 由后台 service worker 请求 `https://chatgpt.com/api/auth/session`（带 host 权限，免 CORS，不依赖标签页是否打开），拿到网页版正在用的 `accessToken`；
2. `refresh_token` 用 `session.sessionToken`，取不到时用非空占位串兜底 —— **必须是非空字符串**，否则 Codex 启动即报 `empty string` 拒绝登录；
3. `account_id` / `plan_type` 优先取 session 顶层字段，回落 accessToken 里的 JWT claims；
4. `id_token` 用 `alg:none` 现场合成（Codex 不验签，只从 payload 读账号信息），签名段填 `synthetic`；
5. 组装成规范格式，用 `chrome.downloads` 下载为 `auth.json`。

> 已知限制：这里没有真正的 OAuth `refresh_token`。access_token 有效期内（约 10 天）Codex 可直接用；过期后 Codex 刷新会失败，回浏览器重新导出一次即可。

## 安装

1. 打开 `chrome://extensions/`
2. 右上角开启「开发者模式」
3. 点「加载已解压的扩展程序」，选择本文件夹（含 `manifest.json` 的这一层）
4. 在工具栏把插件固定出来，方便点击

Edge 浏览器同理，地址栏输 `edge://extensions/`。

## 使用

1. 浏览器先登录 <https://chatgpt.com>
2. 点插件图标，弹窗会自动读取会话，显示头像、邮箱、套餐、Token 倒计时
3. 点「导出 auth.json」，文件下载到默认下载目录
4. 覆盖 Codex 配置：

```powershell
# Windows（先备份）
Copy-Item "$env:USERPROFILE\.codex\auth.json" "$env:USERPROFILE\.codex\auth.json.bak" -Force
Copy-Item "$env:USERPROFILE\Downloads\auth.json" "$env:USERPROFILE\.codex\auth.json" -Force
```

```bash
# macOS / Linux（先备份）
cp ~/.codex/auth.json ~/.codex/auth.json.bak
cp ~/Downloads/auth.json ~/.codex/auth.json
```

5. **完全退出** Codex 客户端再启动（托盘进程也要退干净），验证：`codex login status`

## 常见问题

- **读不到 / 提示未登录**：确认网页版已登录、网络能访问 chatgpt.com（国内需代理）；必要时刷新 ChatGPT 页面后重开插件。
- **Codex 提示 401 / 未登录**：多半 `access_token` 过期（约 10 天），回浏览器重新导出一次即可。
- **覆盖前务必备份**：原 `auth.json` 存成 `.bak`，出问题可恢复。
- **弹窗倒计时归零**：token 过期，需重新登录 ChatGPT 网页再导出。

## 安全说明

`auth.json` 含你的会话凭证，等同于账号登录态，请勿分享或提交到代码仓库。本插件所有处理都在浏览器本地完成，没有外部上传接口。

## 文件结构

```
chatgpt-auth-exporter/
├── manifest.json   # MV3 配置（含 service worker）
├── background.js   # 后台取 session + 触发下载
├── popup.html      # 弹窗界面
├── styles.css      # 样式
├── popup.js        # 交互 + auth.json 构造
└── icon.png        # 图标
```
