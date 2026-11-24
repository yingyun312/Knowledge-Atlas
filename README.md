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
├── contracts/                 # 前后端 V1 共享契约草案、TypeScript 类型与标准 Mock 样例
│   ├── api-contract.v1.md
│   ├── types.v1.ts
│   └── mocks/
├── docs/                      # UI/UX 设计规范、可点击交互线框、产品说明计划书初稿与验收剧本
│   ├── design/
│   │   ├── ui-ux-spec.md
│   │   └── wireframe.html
│   ├── product-plan-draft.md
│   └── qa-and-demo-kit.md
├── backend/                   # 成员 A：FastAPI 知识引擎与知乎官方接口适配（待 A 接入）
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

运行前端单元测试与生产构建检查：

```bash
cd frontend
npm test
npm run build
```

---

## 3. 核心能力与真实边界说明

- **前端已实现能力（B0–B4）**：
  - 发现首页（轻漫游卡片 + 主动搜索双入口、空白输入校验、返回滚动位置恢复、出处外链与摘要级标注）；
  - 深度探索工作台（React Flow 2D 图谱、增量 Patch 合并保留旧节点位置、按需横向/纵向/盲区扩展、点击连线查看 `parentReason / rootReason / novelty`、顶部原始主题锚点与一键回根、弱关联另开独立新主题、列表阅读模式与移动端底部抽屉详情）；
  - 个人知识星空（严格 3 条点星门槛、仅基于已访问节点的回归总结、IndexedDB 持久化与 `localStorage` 降级、按 `explorationId` 1:1 幂等保存、2D SVG 交互星空与刷新复开）。
- **安全与隐私边界**：所有知乎与模型 API 密钥仅存于后端环境变量，前端与构建产物不含任何密钥；首版个人星空保存在当前浏览器本地，不宣称跨设备同步。

---

## 4. 第三方开源依赖声明

本项目独立新建仓库、自主设计与编码，前端主要使用以下通用开源组件（遵循各自开源许可）：
- `React` / `React DOM` (MIT)
- `@xyflow/react` (MIT)
- `lucide-react` (ISC)
- `Vite` / `TypeScript` / `Vitest` (MIT / Apache-2.0)
