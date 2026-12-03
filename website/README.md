# Colorful Control Center 介绍站

`website/` 展示 Colorful Control Center 3.0.0。Vite 读取桌面应用的版本和同一批 [界面截图](../docs/screenshots/README.md)。首发说明与安装指南指向对应标签，下载与校验入口指向 GitHub Latest。

## 本地构建

在 `website/` 使用 Node.js 24 运行以下命令。

```sh
npm ci
npm run dev
npm run build
npm run preview
```

生产文件输出到 `website/dist/`，可直接由静态 HTTP 服务托管。

## Vercel

在 Vercel 导入 `y4Nkk/colorful-control-center`，将生产分支设为 `main`，Root Directory 设为 `website`。在 Root Directory 中启用 **Include source files outside of the Root Directory in the Build Step**，用于读取同仓库的截图与品牌标识。

构建命令、框架和输出目录由 [vercel.json](vercel.json) 定义。Vercel 只构建 Node.js 前端，静态页面无需配置环境变量或 Functions。

发布前在 Preview 检查中英文、浅深主题、窄屏图库和下载链接。GitHub 正式发布并核对公开下载后，将验收过的站点切到生产域名。
