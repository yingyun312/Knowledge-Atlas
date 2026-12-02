# 知脉 Knowledge Atlas｜前端部署与上线配置指南（成员 B）

> **分离部署方案**：前端可部署至 Vercel 或 Cloudflare Pages，FastAPI 使用独立的 HTTPS 域名。联调前填入实际域名。
>
> **适用范围**：`frontend/` 静态构建产物（React + Vite + TypeScript）  
> **前置条件**：FastAPI 以生产模式运行，并通过配置允许前端域名跨域访问。

---

## 1. 核心环境变量清单（仅公开配置，严禁放任何密钥）

| 变量名 | 说明 | 生产推荐值 |
| --- | --- | --- |
| `VITE_API_MODE` | 决定前端默认运行在 Mock 还是 Live 模式 | `live` |
| `VITE_API_BASE_URL` | 后端 HTTPS 源地址。前端会自动附加 `/api/*` 路径，同源反代时留空 | 留空（同源）或 `https://api.example.com` |
| `VITE_PROXY_TARGET` | 仅本地 `npm run dev` 开发代理使用，生产构建不生效 | 本地 `http://127.0.0.1:8000` |

> **安全提醒**：`VITE_*` 变量会打入前端静态 JS 中，**绝对禁止**将 `ZHIHU_ACCESS_SECRET` 或 `LLM_API_KEY` 写入前端 `.env`。

---

## 2. 推荐部署方案（前后端分离为主，Nginx 同源作备选）

### 方式 A：Vercel（首选，零运维）
仓库已预置 [frontend/vercel.json](../frontend/vercel.json) SPA 路由回退配置：
1. 在 Vercel 导入 GitHub 仓库，**Root Directory** 设置为 `frontend`；
2. **Build Command**：`npm run build`；**Output Directory**：`dist`；
3. 在 Project Settings → Environment Variables 添加：
   - `VITE_API_MODE = live`
   - `VITE_API_BASE_URL = https://<成员A后端独立域名>`（不填结尾 `/`）
4. 在后端 `CORS_ALLOW_ORIGINS` 中填写 Vercel 生产源，例如 `https://knowledge-atlas.vercel.app`。

### 方式 B：Cloudflare Pages
Pages 自带 SPA 路由回退，静态文件继续按实际路径提供。[Cloudflare Pages 官方文档](https://developers.cloudflare.com/pages/configuration/serving-pages/#single-page-application-spa-rendering)

1. 导入 GitHub 仓库，**Root Directory** 设为 `frontend`；
2. **Build command**：`npm run build`；**Build output directory**：`dist`；
3. 在 Settings → Environment variables 添加 `VITE_API_MODE=live` 与 `VITE_API_BASE_URL=https://<成员A后端独立域名>`；
4. 成员 A 在后端 `CORS_ALLOW_ORIGINS` 中加入 Cloudflare Pages 分配域名（如 `https://knowledge-atlas.pages.dev`）。

### FastAPI 生产环境变量

| 变量名 | 配置 |
| --- | --- |
| `APP_ENV` | 设为 `production`，关闭调试搜索并启用 API 限流 |
| `CORS_ALLOW_ORIGINS` | 逗号分隔的完整前端源，例如 `https://knowledge-atlas.vercel.app,https://preview.example.com`。地址仅含协议、主机和可选端口 |
| `API_RATE_LIMIT_REQUESTS` | 单个客户端 IP 每个窗口的请求上限，默认 `30` |
| `API_RATE_LIMIT_WINDOW_SECONDS` | 窗口秒数，默认 `60` |

#### 后端容器与私有候选环境

从仓库根目录构建。托管服务的 Docker 构建目录设为 `backend`，健康检查路径设为 `/api/health`。容器默认为生产模式，监听平台指定的 `PORT`，缺省为 `8000`。

```bash
docker build -t knowledge-atlas-api ./backend
docker run --rm -p 127.0.0.1:8000:8000 --env-file backend/.env \
  -e APP_ENV=production -e PORT=8000 \
  -e CORS_ALLOW_ORIGINS=http://127.0.0.1:5173 knowledge-atlas-api
```

托管环境中的知乎与可选模型凭证使用平台的服务端变量配置。部署到已有私有预览环境时，使用平台分配的 HTTPS 地址，分别检查健康接口、前端源的 CORS 预检和一次真实检索，再传给前端配置。直接运行 Python 时，从 `backend` 启动 `uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}"`，并在运行环境设置 `APP_ENV=production`。

限流覆盖发现、开始、扩展和总结，`GET /api/health` 与跨域预检不计入额度。计数在单个后端工作进程内生效，多个进程或实例部署时需由网关统一计数。经过代理时，请把实际可信代理地址交给服务器处理，以便后端正确识别客户端 IP。

### 方式 C：自有服务器 + Nginx 同源部署（免 CORS、推荐用于最终稳定演示）
本地或 CI 执行：
```bash
cd frontend
VITE_API_MODE=live VITE_API_BASE_URL= npm run build
```
将 `frontend/dist/` 上传至服务器（例如 `/var/www/zhimai`），参考 Nginx 配置：
```nginx
server {
    listen 80;
    server_name your-domain.com;

    root /var/www/zhimai;
    index index.html;

    location /api/ {
        proxy_pass http://127.0.0.1:8000/api/;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_read_timeout 60s;
    }

    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

---

## 3. 上线后 5 项必验检查（无痕浏览器 + 手机尺寸）

1. 打开公开链接后默认即处于 **Live 模式**（顶部显示 `Live · 已连接`，无 Mock 调试条直接干扰评委；加 `?debug=1` 或点击状态胶囊仍可展开切换条）。
2. 打开浏览器 Network & Console，确认跨域预检通过、JS/CSS 以正确类型加载、API 返回 JSON，前端构建中没有密钥。健康状态只验证服务可达，真实能力用以下流程验收。
3. 从发现首页点卡片与搜索新问题，均能进入探索工作台并打开真实知乎原文链接。
4. 连续两次按需扩展、点击边查看 Connection、回到根问题预览总结、确认保存点亮星星并刷新复开。
5. 切换手机尺寸（`390×844`）确认底部详情抽屉、搜索与星空页面可正常操作。
