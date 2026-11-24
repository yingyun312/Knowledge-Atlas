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
  - `meta`: `{ retrievedAt, sourceCoverage: 'summary' | 'mixed' | 'full', generation?: 'ai' | 'sources' }`
  - 初版返回 1–3 个分支。`generation: 'sources'` 表示分支来自搜索摘要，边的 `novelty` 为空，不计入新增认知。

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

## 3. 需成员 A 在 11/26 契约冻结前确认的 8 项细节

1. **`NO_NEW_KNOWLEDGE` 表达方式**：采用 `ok: true` + `data.status = "no_new_knowledge"` 还是 `ok: false` + `error.code = "NO_NEW_KNOWLEDGE"`？（B 倾向 `ok: true` + `data.status = "no_new_knowledge"`，因为“没找到新增知识”属于正常业务结果而非服务故障，便于同时附带 `weakSuggestions`。）
2. **知乎 API 真实来源字段**：实际接口是否返回 `author`、发布时间、内容类型（回答/文章/问题）、`access` 级别（多为 `summary` 还是有 `full`）？是否需要 `available?: boolean` 标记失效链接？
3. **`expand` 方向枚举**：首版统一支持 `'lateral' | 'vertical' | 'blindspot'` 还是 `'lateral' | 'vertical'` 加可选 `focusHint`？
4. **请求体长度上限**：`existingNodes` 与 `visitedNodes` 传给后端时，A 侧 Pydantic 校验的最大节点数与单条摘要截断长度是多少？
5. **超时阈值建议**：前端 `fetch` 超时应设为多少秒（建议 `start` / `expand` 25–30s，`recap` 20s，`discover` 10s）？
6. **热榜降级策略**：热榜不可用时，A 是否在 `GET /api/discover` 内自动回落到经许可的预审真实来源卡片并返回 `mode: "curated"`？
7. **部署跨域与路径**：前后端采用同源反代 `/api/*` 还是独立域名 + CORS 白名单？
8. **开发期 Mock 对齐**：请 A 复核 `contracts/mocks/*.mock.json` 字段结构，确认无异议后即可作为 11/27 双方并行开发与联调基线。
