# 知脉 Knowledge Atlas

> **从一次好奇，走向更完整的理解。**  
> 一款以知乎真实问答为底座的知识探索响应式 Web 应用，串联 **发现（Discover）→ 深入（Explore）→ 连接（Connect）→ 积累（My Universe）** 完整闭环。

---

## 1. 仓库结构

```text
knowledge-atlas/
├── frontend/                  # 成员 B：React + TypeScript + Vite + React Flow 前端应用
│   ├── src/
│   │   ├── components/        # 自定义图谱节点/边、来源列表、回归总结与点星弹窗
│   │   ├── lib/               # 图谱增量合并引擎、IndexedDB 持久化、API 客户端与 Mock 适配器
│   │   ├── pages/             # 发现首页 / 探索工作台 / 我的知识星空
│   │   ├── styles/            # 统一设计令牌与桌面/移动端响应式样式
│   │   └── types/             # 与 contracts/types.v1.ts 同步的共享类型
│   └── package.json
├── contracts/                 # 前后端 V1 冻结共享契约、TypeScript 类型与标准 Mock 样例
│   ├── api-contract.v1.md
│   ├── types.v1.ts
│   └── mocks/
├── docs/                      # 设计规范、交互线框、说明书、部署指南、原创声明、演示脚本与验收手册
│   ├── design/
│   │   ├── ui-ux-spec.md
│   │   └── wireframe.html
│   ├── deploy-frontend-guide.md
│   ├── demo-video-and-pitch-script.md
│   ├── originality-and-third-party-b.md
│   ├── product-plan-draft.md
│   ├── qa-and-demo-kit.md
│   └── submission-runbook-b.md
├── backend/                   # 成员 A：FastAPI 知识引擎与知乎官方接口适配
├── .env.example               # 环境变量名称模板（不含任何真实密钥）
└── README.md
```

---

## 2. 快速启动前端（成员 B 交付）

环境要求：`Node.js >= 20`、`npm >= 10`。

```bash
cd frontend
npm install
npm run dev
```

浏览器打开 `http://localhost:5173`：
- **默认 Mock 联调模式**：无需后端即可完整体验双入口、2D React Flow 图谱动态扩展、Connection 三层边解释、稳定 ID 节点复用、弱关联另开新题、认知盲区提示、回归总结确认点星、IndexedDB 刷新复开以及顶部异常模拟器（`NO_NEW_KNOWLEDGE / EMPTY_RESULT / TIMEOUT / RATE_LIMITED`）。
- **接入成员 A 真实后端（Live 模式）**：
  1. 启动成员 A 的 FastAPI 服务（默认 `http://127.0.0.1:8000`）；
  2. 在界面顶栏直接切换为 **Live 真实后端 (`/api`)**，或在 `frontend/.env.local` 中设置 `VITE_API_MODE=live`（如需跨域独立域名则配置 `VITE_API_BASE_URL`）。

当前后端提供健康检查、开发期来源搜索（`APP_ENV=production` 时自动关闭调试搜索并开启限流）、热榜发现、初始图谱、图谱扩展和回归总结。Live 模式已在本机验通真实扩展、总结预览、点星和刷新复开，公网分离部署与最终候选版验收待配置。

运行前端单元测试、生产构建与发布产物安全检查：

```bash
cd frontend
npm test
npm run build
npm run check:release
```

### 启动后端搜索底座

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
test -f .env || cp ../.env.example .env
uvicorn app.main:app --reload
```

在 `backend/.env` 中填写 `ZHIHU_ACCESS_SECRET`，它是知乎开放平台的 Access Secret，不是看山工作台 Token。密钥仅保存在服务端，勿提交或放入前端。访问 `http://127.0.0.1:8000/api/health` 检查服务，`/api/search?q=关键词` 是开发期来源检查入口：权限就绪后才可真实调用；目前尚未接入前端。搜索摘要不代表全文。运行 `python -m pytest -q` 执行后端测试。搜索能力在本进程成功请求过知乎之后才会在健康检查中显示为可用；它不保证后续请求一定成功。

`GET /api/discover` 使用官方热榜生成发现卡片，过滤清洗后缺少摘要的内容。搜索与热榜摘要统一去掉媒体占位、裸链接和引流句，最多返回 200 字（含截断省略号）。为减少热榜额度消耗，同一进程缓存 60 秒并在响应中标记 `cached`；分类筛选暂不支持。热榜和搜索的首次真实调用均已通过，更多主题和异常场景仍需复测。

`POST /api/explorations/start` 先搜索知乎摘要，再调用模型生成初始方向。模型用临时数字引用摘要，后端校验后还原为真实来源 ID。模型返回无效结果、超时或限流时，工作台展示由真实标题、摘要和原文链接组成的资料图。卡片入口按卡片主题重新检索。

`POST /api/explorations/expand` 根据所选节点和方向检索知乎，然后只返回新增的节点、边和来源。可复用已有节点 ID 并补充证据。没有足够新资料时返回 `no_new_knowledge`，模型调用失败时由工作台保留原图并提示。初始图谱和扩展默认使用知乎直答。如需独立的结构化模型，在后端同时配置 `LLM_API_BASE_URL`（服务的版本化基础地址，例如 `https://api.example.com/v1`）、`LLM_API_KEY` 和 `LLM_MODEL`。该模型须支持 Chat Completions 的 `response_format.json_schema`。

`POST /api/explorations/recap` 从已访问节点及这些节点之间的边整理总结和引用。候选内容较多时，可用模型按原题挑选已有片段，模型不可用时由后端选择。保存后的探索和星星存放在当前浏览器。

后端可从 `backend/Dockerfile` 构建生产容器，或用 Python 直接启动。生产模式关闭调试搜索并启用 API 限流。若前后端使用不同域名，后端按实际前端源配置 `CORS_ALLOW_ORIGINS`。启动、变量和验收步骤见[部署指南](docs/deploy-frontend-guide.md)。本机 Python 安装依赖时若遇到证书路径缺失，可检查系统证书配置。本次在 macOS 上使用 `PIP_CERT=/etc/ssl/cert.pem pip install -r requirements.txt` 安装。

首日状态与待确认事项见 [开发首日记录](docs/day-01-backend-notes.md)。

---

## 3. 核心能力与真实边界说明

- **前端已实现能力（Must Have B0–B4 及轻量体验增强）**：
  - 发现首页（轻漫游卡片 + 主动搜索双入口、纯前端领域筛选胶囊、卡片可选「快速拆解」折叠预览、未完成探索本地草稿自动恢复、空白输入校验、返回滚动位置恢复、安全外链校验与摘要级标注）；
  - 深度探索工作台（React Flow 2D 图谱、增量 Patch 合并保留旧节点位置与稳定 ID 复用、按需横向/纵向/盲区扩展与自定义关注点 `focusHint`、局部分支收起/展开、点击连线查看 `parentReason / rootReason / novelty`、顶部原始主题锚点与一键回根、弱关联另开独立新主题、Markdown 路线卡导出、列表阅读模式与移动端底部抽屉详情）；
  - 个人知识星空（严格点星门槛、仅基于已访问节点的回归总结、IndexedDB 持久化与 `localStorage` 降级、按 `explorationId` 1:1 幂等保存、2D SVG 交互星空、同域可解释星群连线、关键词搜索与领域筛选、单条记录导出与删除、刷新完整复开）。
- **安全与隐私边界**：所有知乎与模型 API 密钥仅存于后端环境变量，前端与构建产物不含任何密钥；首版个人星空保存在当前浏览器本地，不宣称跨设备同步。

---

## 4. 第三方开源依赖声明

本项目独立新建仓库、自主设计与编码，前端主要使用以下通用开源组件（遵循各自开源许可）：
- `React` / `React DOM` (MIT)
- `@xyflow/react` (MIT)
- `lucide-react` (ISC)
- `Vite` / `TypeScript` / `Vitest` (MIT / Apache-2.0)
