# 知脉 Knowledge Atlas｜前端部署与上线配置指南（成员 B）

> **最终架构决策（2026-11-25 拍板）**：**轻量化前后端分离部署——前端部署至 Vercel 或 Cloudflare Pages，后端 FastAPI 部署至独立域名**。  
> **适用范围**：`frontend/` 静态构建产物（React + Vite + TypeScript）  
> **前置条件**：成员 A 的 FastAPI 后端已部署到可公网访问的独立域名、已配置受控 `CORSMiddleware` 允许前端域名跨域访问，且已移除开发调试入口 `/api/search`。

---

## 1. 核心环境变量清单（仅公开配置，严禁放任何密钥）

| 变量名 | 说明 | 生产推荐值 |
| --- | --- | --- |
| `VITE_API_MODE` | 决定前端默认运行在 Mock 还是 Live 模式 | `live` |
| `VITE_API_BASE_URL` | 后端 API 根地址（末尾不加斜杠）。若与前端同源反代 `/api/*`，留空即可 | 留空（同源）或 `https://api.example.com` |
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
4. **成员 A 后端必须同步开启 CORS**（在 `backend/app/main.py` 挂载 `CORSMiddleware`，通过环境变量 `CORS_ALLOW_ORIGINS` 传入 Vercel 生产域名，如 `https://knowledge-atlas.vercel.app`）。

### 方式 B：Cloudflare Pages（首选备选，国内访问通常更稳）
仓库已预置 [frontend/public/_redirects](../frontend/public/_redirects)（`/* /index.html 200`）用于 SPA 路由回退：
1. 导入 GitHub 仓库，**Root Directory** 设为 `frontend`；
2. **Build command**：`npm run build`；**Build output directory**：`dist`；
3. 在 Settings → Environment variables 添加 `VITE_API_MODE=live` 与 `VITE_API_BASE_URL=https://<成员A后端独立域名>`；
4. 成员 A 在后端 `CORS_ALLOW_ORIGINS` 中加入 Cloudflare Pages 分配域名（如 `https://knowledge-atlas.pages.dev`）。

### FastAPI 后端分离部署 CORS 参考（供成员 A）
```python
from fastapi.middleware.cors import CORSMiddleware

origins = [o.strip() for o in os.getenv("CORS_ALLOW_ORIGINS", "").split(",") if o.strip()]
if origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Content-Type"],
    )
```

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
2. 打开 Chrome DevTools → Network & Console：确认无跨域 CORS 报错、无 404、无任何密钥或 Token 泄露在前端资源中。
3. 从发现首页点卡片与搜索新问题，均能进入探索工作台并打开真实知乎原文链接。
4. 连续两次按需扩展、点击边查看 Connection、回到根问题预览总结、确认保存点亮星星并刷新复开。
5. 切换手机尺寸（`390×844`）确认底部详情抽屉、搜索与星空页面可正常操作。
