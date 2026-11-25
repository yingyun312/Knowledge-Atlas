# 知脉 Knowledge Atlas｜前后端最小数据与接口契约（V1 草案 · 待 A/B 共同冻结）

> **起草人**：成员 B（前端与产品体验）｜**目标冻结日**：2026-11-26  
> **严格依据**：`Zhimai_V3_Professional_Execution_Plan.md` 第 7.3–7.5 节  
> **协作原则**：本文件为 B 侧基于 V3 执行书整理的对账草案，**须由成员 A 核对实际知乎 API 字段与模型输出后双方共同确认冻结**；冻结后双方同步使用同一套类型，未经协商不单方修改公共字段。

---

## 1. 通用协议约定

- **Base Path**：`/api`（部署时支持同源反代或由后端配置受控 CORS，**前端绝不接触任何 API 密钥**）
- **Content-Type**：`application/json; charset=utf-8`
- **统一响应信封**：
  - 成功：`{ "ok": true, "data": { ... } }`
  - 失败：`{ "ok": false, "error": { "code": "<ERROR_CODE>", "message": "<可读中文提示>", "retryable": true|false } }`
- **标准错误码（建议冻结）**：
  - `INVALID_INPUT`：空白主题、非法字段或超长输入
  - `EMPTY_RESULT`：真实搜索正常执行但未命中相关知乎材料
  - `NO_NEW_KNOWLEDGE`：扩展检索后未发现相对已有图谱有增量价值的新关联（也可用 `ok: true` 配合 `status: "no_new_knowledge"`，待 A 确认二选一）
  - `RATE_LIMITED`：知乎接口或模型 API 触发频率/额度上限
  - `TIMEOUT`：上游检索或生成超时
  - `UPSTREAM_UNAVAILABLE`：外部接口暂时不可用
  - `INTERNAL_ERROR`：未预期服务异常
- **稳定 ID 原则**：
  - `Source.id`：基于知乎稳定内容 ID 或规范化 URL 哈希生成（不随重复请求变化，用于去重）；
  - `Node.id`：基于规范化概念/问题语义标识生成，便于多次扩展时前端复用已有节点而不重复绘制；
  - `Edge.id`：基于 `from + relation + to` 稳定生成；
  - `Star.id`：前端按 `explorationId` 1:1 绑定，后端无需维护用户长期图谱。

---

## 2. 最小接口清单（5 个接口）

### 2.1 `GET /api/health`
检查后端服务健康状态与公开能力状态（严禁返回密钥或内部敏感配置）。
- **响应 `data`**：
  ```json
  {
    "status": "ok",
    "capabilities": {
      "zhihuSearch": true,
      "zhihuHot": true,
      "webSearch": false
    },
    "timestamp": "2026-11-26T10:00:00+08:00"
  }
  ```

### 2.2 `GET /api/discover`
获取发现首页的轻漫游认知卡片。
- **Query 参数**：`category?: string`、`limit?: number`（默认 8，最大 12）
- **响应 `data`**：
  - `mode`: `'live' | 'curated' | 'cached'`（若热榜故障，诚实返回 `'curated'` 或 `'cached'`，附 `notice?: string`，绝不伪装实时热点）
  - `cards`: `DiscoverCard[]`（每张卡含 `id, topic, summary, category, boundary?, suggestedDirection?, sourceIds, sources`）
  - `retrievedAt`: ISO-8601 字符串

### 2.3 `POST /api/explorations/start`
从认知卡片或主动搜索进入探索工作台，生成初始图谱（根节点 + 3–5 个高价值方向）。
- **请求体**：
  ```json
  {
    "topic": "AI 编程工具真的能显著提高开发效率吗？",
    "entry": "search",
    "seedCardId": null,
    "seedSourceIds": []
  }
  ```
- **响应 `data`**：
  - `graph`: `Graph`（`rootId`, `nodes`, `edges`, `sources`）
  - `overview`: 简短初始背景说明（1–3 句）
  - `meta`: `{ retrievedAt, sourceCoverage: 'summary' | 'mixed' | 'full' | 'metadata', generation?: 'ai' | 'sources' }`
  - 初版返回 1–3 个分支。`generation: 'sources'` 表示分支来自搜索摘要回退，边的 `novelty` 为空，不计入新增认知。

### 2.4 `POST /api/explorations/expand`
对当前选中节点进行按需扩展（横向跨领域 / 纵向机制深入 / 沿盲区探索），返回**增量补丁**（不重建整张图）。
- **请求体**：
  ```json
  {
    "rootTopic": "AI 编程工具真的能显著提高开发效率吗？",
    "rootId": "n_root",
    "targetNodeId": "n_delivery",
    "direction": "lateral",
    "focusHint": null,
    "pathNodeIds": ["n_root", "n_delivery"],
    "existingNodes": [
      { "id": "n_root", "title": "AI 编程工具真的能显著提高开发效率吗？", "summary": "..." },
      { "id": "n_delivery", "title": "代码产出 vs 端到端交付效率", "summary": "..." }
    ],
    "existingSourceIds": ["src_1", "src_2"]
  }
  ```
- `existingNodes` 最多 25 条，单条摘要最多 200 个字符。根节点、目标节点和随请求发送的路径节点必须包含在内，优先保留这三类节点。`existingSourceIds` 最多 300 条。
- **响应 `data`**：
  - `status`: `'expanded' | 'no_new_knowledge'`
  - `nodes`: `Node[]`（新节点，若含已有节点 ID，前端按稳定 ID 复用而不重复绘制）
  - `edges`: `Edge[]`（每条关键边必带 `parentReason`, `rootReason`, `novelty`, `sourceIds`, `state`）
  - `sources`: `Source[]`（新增来源）
  - `weakSuggestions`: `WeakSuggestion[]`（有潜在价值但与原题关系较弱的延伸方向，前端单独呈现为“另开独立新主题”入口，不硬连主图）
  - `message?`: 无新增知识时的友好说明

### 2.5 `POST /api/explorations/recap`
用户点击「保存/结束探索」时调用，**严格仅依据用户已访问节点与对应来源**生成回归原始主题的简短总结。
- **请求体**：
  ```json
  {
    "rootTopic": "AI 编程工具真的能显著提高开发效率吗？",
    "visitedNodes": [
      { "id": "n_root", "title": "...", "summary": "...", "sourceIds": ["src_1"] },
      { "id": "n_delivery", "title": "...", "summary": "...", "sourceIds": ["src_1"] }
    ],
    "visitedEdges": [
      { "from": "n_root", "to": "n_delivery", "relation": "prerequisite", "rootReason": "...", "novelty": "..." }
    ],
    "sources": [
      { "id": "src_1", "title": "...", "url": "...", "access": "summary" }
    ]
  }
  ```
- **响应 `data`**：
  - `summary`: 回归原始主题的新增理解总结（不含未访问节点）
  - `keyTakeaways`: `string[]`（2–4 条）
  - `openQuestions`: `string[]`（仍未解决或缺乏证据的待核实问题）
  - `sourceIds`: `string[]`
  - `evidenceNotice?`: 若全部为摘要级或依据有限，给出明确标注

---

## 3. 11/24 对账进展与 11/26 契约冻结待确认项

### 已达成一致（11/24 A/B 同步确认）
1. **`NO_NEW_KNOWLEDGE` 表达方式**：采用正常业务响应 `ok: true` + `data.status = "no_new_knowledge"`，并可携带 `weakSuggestions` 与 `message`。
2. **`expand` 统一入口**：横向（`lateral`）、纵向（`vertical`）、盲区（`blindspot`）共用 `POST /api/explorations/expand`（可选附带 `focusHint`）。
3. **初始图谱资料回退模式**：`start` 响应通过 `meta.generation?: 'ai' | 'sources'` 显式标注；`'sources'` 回退分支的边 `novelty` 置空，不计入点星增量条件。
4. **`sourceCoverage` 补齐 `'metadata'`**：覆盖纯元信息来源（无正文/摘要）场景；`Source.access` 为 `'summary' | 'full' | 'metadata'`，`author` 缺失时置 `null`。

### 待 11/26 最终冻结前确认的 4 项
1. **请求体长度上限**：B 侧已防御性限制 `existingNodes` / `visitedNodes` 最多 25 条、单条 `summary` 截断 200 字，请 A 确认 Pydantic 上限是否一致。
2. **语义去重与稳定 ID 策略**：`expand` 阶段的跨分支节点复用策略（A 指出不能仅靠标题哈希，需结合上下文）；前端按 `Node.id` 稳定复用并保留旧坐标。
3. **超时与限流参数**：当前后端搜索 9s + 模型 12s，前端 `start` / `expand` 超时设为 30s、`recap` 20s、`discover` 10s；请 A 结合 `expand` 实测确认是否需微调。
4. **公网部署方案与跨域**：确认后端 FastAPI 最终托管方式（同源 `/api` 反代或独立域名 + CORS 白名单），以及上线前移除开发期 `/api/search` 调试口。
