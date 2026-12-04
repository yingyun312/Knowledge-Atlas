# 知脉 Knowledge Atlas｜前后端最小数据与接口契约（V1 已冻结 · 2026-11-25）

> **起草与核对**：成员 B + 成员 A｜**状态**：V1 已冻结（2026-11-25），2026-11-26 按实现复核
>
> **严格依据**：`Zhimai_V3_Professional_Execution_Plan.md` 第 7.3–7.5 节  
> **协作原则**：本文件已结合真实后端实现与团队拍板结果完成冻结，双方同步使用同一套类型与边界，未经协商不单方破坏公共字段。

---

## 1. 通用协议约定

- **Base Path**：`/api`（部署时支持同源反代或由后端配置受控 CORS，**前端绝不接触任何 API 密钥**）
- **Content-Type**：`application/json; charset=utf-8`
- **统一响应信封**：
  - 成功：`{ "ok": true, "data": { ... } }`
  - 失败：`{ "ok": false, "error": { "code": "<ERROR_CODE>", "message": "<可读中文提示>", "retryable": true|false } }`
- **标准错误码**：
  - `INVALID_INPUT`（422）：空白主题、非法字段或超长输入
  - `EMPTY_RESULT`（404）：发现接口无可展示来源，或初始探索没有可用的知乎搜索摘要
  - `RATE_LIMITED`（429）：产品入口、知乎接口或模型 API 触发频率或额度上限
  - `TIMEOUT`：上游检索或生成超时
  - `UPSTREAM_UNAVAILABLE`：外部接口暂时不可用
  - `INTERNAL_ERROR`：未预期服务异常
- **稳定 ID 规则**：
  - `Source.id` 优先哈希知乎内容类型和内容 ID，缺失时用规范化 URL。
  - `Node.id` 按节点生成方式使用主题、规范化标题、领域或来源等字段派生。命中已有节点时可返回原 ID 复用。
  - `Edge.id` 由 `from + relation + to` 派生。
  - `Star.id` 为 `star_${explorationId}`，同一探索在浏览器本地保存时更新原星星。

---

## 2. 最小接口清单（5 个接口）

### 2.1 `GET /api/health`
检查后端是否可达。知乎能力字段记录当前进程最近一次调用的结果，首次调用前为 `false`。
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
- **Query 参数**：`limit?: number`（默认 8，范围 1–12）。`category` 保留为可选字段，当前填入非空分类返回 `INVALID_INPUT`。
- **响应 `data`**：
  - `mode`: `'live' | 'cached'`。缓存有效期 60 秒，命中时附 `notice`。缓存到期且热榜失败时返回上游错误。共享类型保留 `'curated'` 供预审卡片使用。
  - `cards`: `DiscoverCard[]`（每张卡含 `id, topic, summary, category, boundary?, suggestedDirection?, sourceIds, sources`）
  - `retrievedAt`: ISO-8601 字符串

### 2.3 `POST /api/explorations/start`
从认知卡片或主动搜索进入探索工作台，生成根节点及 1–3 个有来源的分支。主题须为去掉首尾空白后非空的字符串，请求字段最长 200 个字符。没有可用摘要时返回 `EMPTY_RESULT`。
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
  - `nodes`: `Node[]`（每次最多 4 项，含已有节点 ID 时前端合并资料并保留坐标）
  - `edges`: `Edge[]`（每条关键边必带 `parentReason`, `rootReason`, `novelty`, `sourceIds`, `state`）
  - `sources`: `Source[]`（新增来源）
  - `weakSuggestions`: `WeakSuggestion[]`（有潜在价值但与原题关系较弱的延伸方向，前端单独呈现为“另开独立新主题”入口，不硬连主图）
  - `message?`: 无新增知识时的友好说明

扩展完成但没有可用摘要或可支持的新关联时，返回 HTTP 200，`status: "no_new_knowledge"`，`nodes`、`edges` 和 `sources` 均为空，可带弱关联建议。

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
  - `keyTakeaways`: `string[]`（最多 4 条，材料不足时按实际条数返回）
  - `openQuestions`: `string[]`（仍未解决或缺乏证据的待核实问题）
  - `sourceIds`: `string[]`
  - `evidenceNotice?`: 若全部为摘要级或依据有限，给出明确标注

`visitedNodes` 最多 25 条，每条摘要最多 200 个字符。`visitedEdges` 的两端必须都在提交的节点中，节点引用的来源须包含在 `sources` 中。返回的引用只来自所选的已访问内容。总结阶段不会重新检索。

---

## 3. 已冻结契约决策（2026-11-25 最终确认）

1. **`NO_NEW_KNOWLEDGE` 表达方式**：采用正常业务响应 `ok: true` + `data.status = "no_new_knowledge"`，并可携带 `weakSuggestions` 与 `message`。
2. **`expand` 统一入口**：横向（`lateral`）、纵向（`vertical`）、盲区（`blindspot`）共用 `POST /api/explorations/expand`。三种方向都可传入 `focusHint`，检索查询取其前 60 字符，生成继续遵循所选方向。
3. **初始图谱资料回退模式**：`start` 响应通过 `meta.generation?: 'ai' | 'sources'` 显式标注；`'sources'` 回退分支的边 `novelty` 置空，不计入点星增量条件。
4. **来源覆盖**：`Source.access` 支持 `'summary' | 'full' | 'metadata'`，`author` 缺失时置 `null`。当前来源摘要先移除媒体占位、裸 URL 及「更多资讯请下载…」引流句，再限长到 200 个 Unicode 码点，截断的省略号计入上限。清洗后为空的搜索来源标为 `metadata` 且省略 `snippet`，发现页过滤此类来源，全部被过滤时返回 `404 EMPTY_RESULT`。图谱仅使用有效摘要，当前覆盖标为 `summary`。界面的摘要说明保持与返回资料一致，全文通过知乎原文链接查看。
5. **F1 请求体长度上限**：`existingNodes` / `visitedNodes` 最多 **25 条**，单条 `summary` 最多 **200 个字符**，`existingSourceIds` 最多 **300 条**（前端优先保留 `rootId`、`targetNodeId` 及最近路径节点，两端已严格同步）。
6. **F2 跨分支节点复用与稳定 ID**：后端通过 `reuseNodeId` 与 `Node.id` 稳定标识复用已有概念；前端保留原节点画布坐标不重绘，同时去重合并新增的 `sourceIds`、`domains`、`conditions` 与 `blindSpot`。
7. **F3 前后端超时与重试配对**：后端单次上游搜索超时 `9s` + 模型调用超时 `12s`；前端 `fetch` 超时定为 `health 8s / discover 15s / start 32s / expand 35s / recap 25s`（保留约 10s 级联与网络冗余）。
8. **F4 部署架构与安全收口**：分离部署使用独立的前端和 API HTTPS 域名，实际域名待配置。前端设置 `VITE_API_MODE=live` 与 `VITE_API_BASE_URL`，后端以 `APP_ENV=production` 启用入口限流并关闭 `/api/search`，通过 `CORS_ALLOW_ORIGINS` 允许前端域名。也可按部署指南走同源反代。

## 4. 联调样例

- [正常探索、节点复用与回归总结](mocks/exploration-normal.mock.json)
- [扩展无新增知识](mocks/expand-no-new-knowledge.mock.json)
- [初始探索无可用摘要或输入无效](mocks/errors-and-empty.mock.json)
