# 知脉 Knowledge Atlas｜第二阶段后端补齐与联调交接清单（B → A）

> **交接发起方**：成员 B（前端与产品体验）｜**目标接收方**：成员 A（后端与知识引擎）  
> **当前仓库基线**：`main`（已合并 A 的 `205765c` 与 B 的契约冻结微调）  
> **关联契约**：[contracts/api-contract.v1.md](../contracts/api-contract.v1.md) · [contracts/types.v1.ts](../contracts/types.v1.ts)

---

## 0. 2026-11-25 进度同步与 A 侧剩余待办（仅剩 3 项）

在 `205765c` 中，A 已顺利完成 **P0（独立 `LLM_*` JSON Schema 结构化输出）** 与 **P1（`POST /api/explorations/expand`）**，且 V1 契约 F1–F4 已全部冻结（主案例定稿为 **「AI 编程能否显著提效」**；部署选定 **Vercel / Cloudflare Pages + 后端独立域名** 前后端分离方案；前端 `discover/start/expand/recap` 超时已调优为 `15s/32s/35s/25s`）。

接下来 A 侧仅需收口以下 **3 项**：
1. **实现 `POST /api/explorations/recap`（P2）**：严格依据前端传来的 `visitedNodes`、`visitedEdges`、`sources` 生成回归总结、关键收获、开放问题及摘要级 `evidenceNotice`。
2. **分离部署所需的后端配置（P3）**：在 `backend/app/main.py` 增加受控 `CORSMiddleware`（读取 `CORS_ALLOW_ORIGINS` 环境变量允许前端生产域名跨域，参考 [deploy-frontend-guide.md](deploy-frontend-guide.md)），并在公网部署前移除或关闭 `/api/search` 调试入口、补充基础限流。
3. **主案例真实联调与文档核对**：使用真实密钥围绕已定稿主案例 **「AI 编程能否显著提效」** 复测连续两次扩展（含跨学科横向 + 盲区检索）及 `recap`，并核对补齐 [product-plan-draft.md](product-plan-draft.md) 第 5.2 节 `[待 A 核对]` 技术能力边界。

---

## 1. 当前对接基线（前端已就绪部分）

截至 commit `5528242`，B 侧前端已完整交付并完成与 A 首日接口（`health` / `discover` / `start`）的兼容适配（`vitest` 6/6 通过、`tsc -b && vite build` 零报错通过）：
- 三大页面已就绪：发现首页（热榜卡片 + 全局搜索）、2D React Flow 探索工作台（增量布局、边详情、路径回退、回根锚点、列表模式、移动端抽屉）、我的知识星空（IndexedDB 按 `explorationId` 1:1 幂等保存与刷新复开）；
- 已完整接入 `meta.generation === 'sources'` 资料回退提示横幅、空 `novelty` 不计入点星增量校验、未上线接口 404 友好提示及错误横幅关闭按钮；
- 在 `expand` / `recap` 尚处于 Mock 阶段时，前端通过顶栏可一键切换 **Mock / Live** 进行开发和交互验证；一旦 A 补齐后续接口，无需大改前端结构即可直接全链路 Live 联调。

---

## 2. 需双方立即拍板冻结的最后 4 项契约细节

为确保 11/26 正式冻结契约后不再反复返工，请 A 核对以下 4 项默认值（**无异议回复 OK 即可，需调整请直接改数**）：

| 编号 | 待冻结项 | B 侧当前建议与前端已实现行为 | 请 A 确认 |
| --- | --- | --- | --- |
| **F1** | 请求体长度上限 | 前端已在 `expand` 的 `existingNodes` 与 `recap` 的 `visitedNodes` 中防御性限制**最多 25 个节点**、单条 `summary` 截断 **≤ 200 字**；请确认 A 侧 Pydantic 校验上限与之一致（或更宽松） | `[ ] 确认 / 调整为 ___` |
| **F2** | 跨分支节点复用与稳定 ID | 前端按 `Node.id` 严格去重复用：若 `expand` 返回的节点 ID 已存在于图谱中，前端**保留其原有画布坐标不重绘**，并保守合并新增 `sourceIds`；请 A 确保同一核心概念跨分支命中时返回一致的稳定 ID，并在上下文出现语义冲突时拆分为不同 ID | `[ ] 确认` |
| **F3** | 前后端超时与重试配对 | 后端当前搜索 9s + 模型 12s；前端 `fetch` 超时当前设置为：`health` 8s、`discover` 10s、`start` 30s、`expand` 30s、`recap` 20s；若 `expand` 需要二次检索 + 生成，30s 是否够用？ | `[ ] 确认 / 调整为 ___` |
| **F4** | 公网部署与跨域策略 | 若前后端同源部署（`/api/*` 反代），前端无需改动；若前后端分开部署（独立域名），需在 FastAPI 配置受控 `CORSMiddleware` 白名单并在前端配置 `VITE_API_BASE_URL`；**公网部署前须移除 `/api/search` 调试口并补充基础限流** | `[ ] 选同源 / 独立域名` |

---

## 3. A 侧接下来需要补齐的任务清单（按优先级 P0–P3）

### P0（最关键技术卡点）：落实稳定的结构化 JSON 模型通道
- **现状问题**（来自 [day-01-backend-notes.md](day-01-backend-notes.md)）：`zhida-fast-1p5` 无 JSON Schema 保证且偶发 429，实测容易退回 `sources` 资料图。若该问题不解决，后续 `expand`（三层边解释 + 盲区）和 `recap` 将无法稳定体现知脉的核心产品差异化。
- **需要 A 完成**：
  1. 在 `.env` 中接入支持稳定 JSON / Structured Output 的大模型通道（对应 `LLM_API_BASE_URL`、`LLM_API_KEY`、`LLM_MODEL`，如看山工作台 Token 或兼容 OpenAI Structured Output 的模型）；
  2. 将现有的 `generation: 'sources'` 资料回退继续保留为最终兜底，但确保常规场景下 `start` 与 `expand` 能稳定产出校验通过的结构化知识图谱。

---

### P1：实现 `POST /api/explorations/expand`（M3 + M4 + M5 核心接口）

前端在实际调用 `POST /api/explorations/expand` 时发送的 JSON 请求体如下（详见 [ExplorePage.tsx](../frontend/src/pages/ExplorePage.tsx)）：

```json
{
  "rootTopic": "原始根问题标题",
  "rootId": "n_root_xxx",
  "targetNodeId": "当前点击扩展的节点 ID",
  "direction": "lateral | vertical | blindspot",
  "focusHint": "当 direction 为 blindspot 时传入该节点的 blindSpot 文本，否则为 null",
  "pathNodeIds": ["n_root_xxx", "n_current"],
  "existingNodes": [
    { "id": "n_root_xxx", "title": "...", "summary": "≤200字", "sourceIds": ["src_..."] }
  ],
  "existingSourceIds": ["src_..."]
}
```

前端期望接收的响应结构（`ok: true`）：

```json
{
  "ok": true,
  "data": {
    "status": "expanded",
    "nodes": [
      {
        "id": "n_稳定唯一ID",
        "type": "question | concept | claim | evidence",
        "title": "节点标题",
        "summary": "简明解释",
        "domains": ["领域标签1", "跨学科标签2"],
        "sourceIds": ["src_真实来源ID"],
        "state": "supported | limited | disputed | hypothesis",
        "blindSpot": "可选：有资料依据的认知盲区或待核查前提",
        "conditions": ["可选：关键适用条件"]
      }
    ],
    "edges": [
      {
        "id": "e_稳定唯一ID",
        "from": "targetNodeId 或已有节点 ID",
        "to": "新节点 ID 或复用的已有节点 ID",
        "relation": "related | prerequisite | explains | supports | challenges | depends_on",
        "parentReason": "与父节点的直接联系",
        "rootReason": "如何帮助解释原始主题（允许沿路径间接帮助，但须讲清）",
        "novelty": "相对 existingNodes 的新增认知增量（不能为空）",
        "sourceIds": ["src_真实来源ID"],
        "state": "supported | limited | disputed | hypothesis"
      }
    ],
    "sources": [
      {
        "id": "src_稳定唯一ID",
        "url": "https://...zhihu.com/...",
        "title": "来源标题",
        "author": "作者名或 null",
        "kind": "zhihu",
        "access": "summary | full | metadata",
        "snippet": "摘录片段",
        "retrievedAt": "ISO-8601"
      }
    ],
    "weakSuggestions": [
      {
        "topic": "与原题关系较弱但值得独立探索的延伸方向",
        "reason": "为何不直接连入主图及建议另开探索的原因",
        "domains": ["可选领域标签"]
      }
    ],
    "message": "可选提示"
  }
}
```

**硬性行为与验收要求**：
1. **每次扩展返回 1–4 个有价值新节点/方向**，不凑数；支持根据 `direction` 区分行为：`lateral`（跨问题/跨学科桥梁）、`vertical`（前置知识/底层机制）、`blindspot`（结合 `focusHint` 补足条件或盲区检索）；
2. **Connection 与不强连规则**：每条有效边必须同时说清 `parentReason`、`rootReason`、`novelty` 且有 `sourceIds` 支撑；若检索结果跑题或与原题联系太弱，**不要强行塞进 `nodes`/`edges`**，应放入 `weakSuggestions`；若相对 `existingNodes` 无新增认知增量，返回 `status: "no_new_knowledge"` + `nodes: []` + `edges: []` + 友好 `message`；
3. **盲区与证据诚实性（M5）**：至少能在部分核心节点产出有依据的 `blindSpot` 或 `conditions`；不强造正反方、不虚构可信度打分；摘要级来源坚持 `access: "summary"`。

---

### P2：实现 `POST /api/explorations/recap`（M6 回归总结接口）

前端在用户满足点星门槛后调用，**仅发送用户实际点击访问过的节点与边**（详见 [graphEngine.ts](../frontend/src/lib/graphEngine.ts)）：

```json
{
  "rootTopic": "原始根问题标题",
  "visitedNodes": [
    { "id": "...", "title": "...", "summary": "≤200字", "sourceIds": ["src_..."] }
  ],
  "visitedEdges": [
    { "from": "...", "to": "...", "relation": "explains", "rootReason": "...", "novelty": "..." }
  ],
  "sources": [
    { "id": "src_...", "title": "...", "url": "https://...", "access": "summary" }
  ]
}
```

前端期望响应结构：

```json
{
  "ok": true,
  "data": {
    "summary": "回归原始主题的新增理解总结（严禁提及未访问节点）",
    "keyTakeaways": ["收获要点 1", "收获要点 2"],
    "openQuestions": ["仍未解决或缺少证据的开放问题"],
    "sourceIds": ["src_..."],
    "evidenceNotice": "若引用来源均为摘要级别，明确说明：如“本次引用的 N 条材料均为搜索摘要级别，未核读全文。”"
  }
}
```

---

### P3：稳定性测试、公网部署与文档核对
1. **多主题与异常复测**：在多道非预设题（建议用 [qa-and-demo-kit.md](qa-and-demo-kit.md) 中的 `T1–T6`）上实测 `discover`、`start`、`expand`（连续两次含跨领域）、`recap` 与超限/超时/空结果；核查 3 个不同领域主题的关键边与知乎原文可访问性。
2. **后端公网托管与安全收口**：确认 FastAPI 的部署方式，上线前移除或关闭 `/api/search` 调试入口，补充受控 CORS 与接口限流；确保密钥只留在服务端环境变量。
3. **补充说明书技术段落**：在 [product-plan-draft.md](product-plan-draft.md) 第 5.2 节中补齐标有 `[待 A 核对]` 的真实开放能力清单、内容覆盖级别说明与依赖许可声明。

---

## 4. 本地 Live 全链路联调快速步骤

A 补齐 `P0–P2` 后，按以下步骤本地联调：
1. **A 启动后端**：`cd backend` → 配置 `backend/.env`（含 `ZHIHU_ACCESS_SECRET` 及模型密钥）→ `uvicorn app.main:app --reload`（默认 `http://127.0.0.1:8000`）。
2. **B 启动前端**：`cd frontend && npm run dev`（`http://localhost:5173`，Vite 自动将 `/api` 代理至 `8000`），在页面顶栏下拉框从 `Mock` 切换为 **`Live 真实后端 (/api)`**。
3. **逐项验通**：
   - [ ] 发现页热榜卡片可点击进入探索，主动搜索非预设题可生成 AI 初始图谱（非频繁回退 `sources`）；
   - [ ] 对新题连续执行两次扩展（至少一次「横向跨领域拓展」），旧节点坐标不变，重复节点 ID 复用不重绘；
   - [ ] 点击任意关键连线可读 `parentReason / rootReason / novelty`；至少看到一条有依据的 `blindSpot` 或 `conditions`，点击知乎原文可打开；
   - [ ] 点击「回到根问题」→「保存/结束探索」预览仅含已访问内容的总结 → 确认点星 → 刷新页面后在「我的星空」点击复开，且重复保存星数不虚增。
