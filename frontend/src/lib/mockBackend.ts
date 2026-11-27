import type {
  ApiResponse,
  DiscoverCard,
  DiscoverResponseData,
  ExpandExplorationRequest,
  ExpandExplorationResponseData,
  HealthData,
  RecapExplorationRequest,
  RecapExplorationResponseData,
  SimulatedFault,
  StartExplorationRequest,
  StartExplorationResponseData,
} from '../types/atlas';

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
const nowIso = () => new Date().toISOString();

const MOCK_CARDS: DiscoverCard[] = [
  {
    id: 'mock_card_ai_coding',
    topic: 'AI 编程工具真的能显著提高开发效率吗？',
    category: '技术 × 经济学',
    summary:
      '代码产出速度与完整项目交付效率并非同一指标；是否提效取决于任务确定性、代码审查与长期维护成本。',
    boundary: '待核查条件：独立原型开发 vs 多人复杂遗留代码库',
    suggestedDirection: '区分编码速度与端到端交付周期',
    sourceIds: ['mock_src_ai_1'],
    sources: [
      {
        id: 'mock_src_ai_1',
        url: 'https://www.zhihu.com/search?type=content&q=AI%E7%BC%96%E7%A8%8B%E5%B7%A5%E5%85%B7+%E5%BC%80%E5%8F%91%E6%95%88%E7%8E%87',
        title: '【Mock 示例】AI 写代码更快，为什么项目交付周期未必缩短？',
        author: '示例工程效率作者（Mock）',
        kind: 'zhihu',
        access: 'summary',
        snippet: '编码通常只占研发总周期的一部分，PR 评审、测试验证和需求澄清更容易成为瓶颈。',
        retrievedAt: nowIso(),
      },
    ],
  },
  {
    id: 'mock_card_subway',
    topic: '为什么很多城市地铁运营亏损却仍然大力修建？',
    category: '城市经济 × 公共政策',
    summary:
      '如果只看票务现金流，多数城市地铁难以覆盖折旧与运营成本；但从土地增值、通勤外部性与城市空间结构看，收益往往沉淀在票箱之外。',
    boundary: '待核查条件：客流强度门槛与地方财政负债承受力',
    suggestedDirection: '横向对比财务口径与公共经济学外部性',
    sourceIds: ['mock_src_sub_1'],
    sources: [
      {
        id: 'mock_src_sub_1',
        url: 'https://www.zhihu.com/search?type=content&q=%E5%9C%B0%E9%93%81%E4%BA%8F%E6%8D%9F+%E4%B8%BA%E4%BB%80%E4%B9%88%E8%BF%98%E8%A6%81%E4%BF%AE',
        title: '【Mock 示例】如何理解城市轨道交通的“票箱亏损”与综合社会收益？',
        author: null,
        kind: 'zhihu',
        access: 'summary',
        snippet: '轨道交通的外部收益常体现在沿线土地溢价与商业集聚，而非单纯票务收入。',
        retrievedAt: nowIso(),
      },
    ],
  },
  {
    id: 'mock_card_sleep',
    topic: '周末补觉真的能还清工作日的“睡眠债”吗？',
    category: '健康 × 认知科学',
    summary:
      '周末延长睡眠可在一定程度上缓解主观困倦，但可能制造“社会时差”，对昼夜节律与代谢指标的恢复存在条件限制。',
    boundary: '待核查条件：偶发熬夜 vs 长期慢性睡眠剥夺',
    suggestedDirection: '区分主观疲劳改善与生理指标恢复',
    sourceIds: ['mock_src_sleep_1'],
    sources: [
      {
        id: 'mock_src_sleep_1',
        url: 'https://www.zhihu.com/search?type=content&q=%E5%91%A8%E6%9C%AB%E8%A1%A5%E8%A7%89+%E7%9D%A1%E7%9C%A0%E5%80%BA',
        title: '【Mock 示例】周末睡懒觉与社会时差对昼夜节律的影响讨论',
        author: '示例睡眠研究者（Mock）',
        kind: 'zhihu',
        access: 'summary',
        snippet: '部分实证研究指出周末补觉难以完全逆转连续缺觉造成的代谢紊乱。',
        retrievedAt: nowIso(),
      },
    ],
  },
  {
    id: 'mock_card_grad_job',
    topic: '计算机本科毕业应该直接工作还是读研？',
    category: '职业规划 × 高等教育',
    summary:
      '不存在普适标准答案；决策取决于岗位对学历门槛的敏感度、科研兴趣、机会成本以及三年行业周期波动。',
    boundary: '待核查条件：应用工程岗 vs 算法研究岗，以及目标院校层次',
    suggestedDirection: '拆解机会成本与岗位分化条件',
    sourceIds: ['mock_src_grad_1'],
    sources: [
      {
        id: 'mock_src_grad_1',
        url: 'https://www.zhihu.com/search?type=content&q=%E8%AE%A1%E7%AE%97%E6%9C%BA%E6%9C%AC%E7%A7%91+%E5%B7%A5%E4%BD%9C+%E8%AF%BB%E7%A0%94',
        title: '【Mock 示例】不同赛道下计算机本科直入职场与读研的长期回报差异',
        author: null,
        kind: 'zhihu',
        access: 'summary',
        snippet: '工程实战岗位更看重早期项目经验，而部分核心研发岗存在明显学历筛选门槛。',
        retrievedAt: nowIso(),
      },
    ],
  },
  {
    id: 'mock_card_remote',
    topic: '远程办公会削弱职场新人的长期成长吗？',
    category: '组织行为 × 职场',
    summary:
      '远程办公减少通勤并提升深度专注时间，但也降低了线下“旁听式隐性学习”与弱连接指导的频率。',
    boundary: '待核查条件：团队文档规范度与新人主动沟通能力',
    suggestedDirection: '区分短期产出与长期隐性知识传递',
    sourceIds: ['mock_src_rem_1'],
    sources: [
      {
        id: 'mock_src_rem_1',
        url: 'https://www.zhihu.com/search?type=content&q=%E8%BF%9C%E7%A8%8B%E5%8A%9E%E5%85%AC+%E6%96%B0%E4%BA%BA%E6%88%90%E9%95%BF',
        title: '【Mock 示例】混合办公模式下新人指导成本与反馈频率的变化',
        author: '示例组织研究者（Mock）',
        kind: 'zhihu',
        access: 'summary',
        snippet: '资深成员效率可能上升，但新人缺少即时口头答疑和上下文耳濡目染。',
        retrievedAt: nowIso(),
      },
    ],
  },
  {
    id: 'mock_card_battery',
    topic: '固态电池量产后，燃油车会被彻底淘汰吗？',
    category: '新能源 × 产业经济学',
    summary:
      '技术指标突破不等于全成本替代；市场格局还取决于良率爬坡、补能基础设施、寒冷地区表现与商用重载场景需求。',
    boundary: '待核查条件：车规级循环寿命、成本曲线与充电网络',
    suggestedDirection: '从材料机制横向延展到产业链成本曲线',
    sourceIds: ['mock_src_bat_1'],
    sources: [
      {
        id: 'mock_src_bat_1',
        url: 'https://www.zhihu.com/search?type=content&q=%E5%9B%BA%E6%80%81%E7%94%B5%E6%B1%A0+%E9%87%8F%E4%BA%A7+%E7%87%83%E6%B2%B9%E8%BD%A6',
        title: '【Mock 示例】半固态与全固态电池在良率与成本上的产业约束',
        author: '示例新能源从业者（Mock）',
        kind: 'zhihu',
        access: 'summary',
        snippet: '实验室能量密度领先并不意味着短期内具备大规模车规成本优势。',
        retrievedAt: nowIso(),
      },
    ],
  },
];

function checkSimulatedFault(
  fault: SimulatedFault,
  phase: 'start' | 'expand' | 'discover',
): ApiResponse<never> | null {
  if (fault === 'empty_result' && phase === 'start') {
    return {
      ok: false,
      error: {
        code: 'EMPTY_RESULT',
        message: '未检索到与该主题相关的知乎资料，建议缩短关键词或换一种提问方式（Mock 模拟）。',
        retryable: false,
      },
    };
  }
  if (fault === 'timeout') {
    return {
      ok: false,
      error: {
        code: 'TIMEOUT',
        message: '检索与分析耗时较长，请求已超时。已有图谱与内容完整保留，可直接重试（Mock 模拟）。',
        retryable: true,
      },
    };
  }
  if (fault === 'rate_limited') {
    return {
      ok: false,
      error: {
        code: 'RATE_LIMITED',
        message: '当前检索或模型调用额度受限，请稍后再试；你仍可继续阅读当前图谱与已保存星空（Mock 模拟）。',
        retryable: true,
      },
    };
  }
  if (fault === 'upstream_unavailable') {
    return {
      ok: false,
      error: {
        code: 'UPSTREAM_UNAVAILABLE',
        message: '外部检索服务暂不可用，系统不会生成无来源的虚构节点（Mock 模拟）。',
        retryable: true,
      },
    };
  }
  return null;
}

export async function mockHealth(): Promise<ApiResponse<HealthData>> {
  await delay(120);
  return {
    ok: true,
    data: {
      status: 'ok',
      capabilities: { zhihuSearch: false, zhihuHot: false, webSearch: false },
      timestamp: nowIso(),
    },
  };
}

export async function mockDiscover(
  fault: SimulatedFault,
): Promise<ApiResponse<DiscoverResponseData>> {
  await delay(240);
  const f = checkSimulatedFault(fault, 'discover');
  if (f) return f;

  return {
    ok: true,
    data: {
      isMock: true,
      mode: 'curated',
      notice:
        '当前运行在前端 Mock 联调模式（非实时知乎数据）。配置成员 A 后端 API 后将自动切换为真实知乎检索与热榜。',
      cards: MOCK_CARDS,
      retrievedAt: nowIso(),
    },
  };
}

export async function mockStartExploration(
  req: StartExplorationRequest,
  fault: SimulatedFault,
): Promise<ApiResponse<StartExplorationResponseData>> {
  await delay(420);
  const trimmed = req.topic.trim();
  if (!trimmed || Array.from(trimmed).length > 200) {
    return {
      ok: false,
      error: {
        code: 'INVALID_INPUT',
        message: !trimmed ? '请输入非空的探索主题。' : '探索主题最多 200 个字符。',
        retryable: false,
      },
    };
  }

  const f = checkSimulatedFault(fault, 'start');
  if (f) return f;

  if (trimmed.includes('不存在的随机词')) {
    return {
      ok: false,
      error: {
        code: 'EMPTY_RESULT',
        message: '未找到与该随机词匹配的知乎讨论，系统不会凭空生成节点。',
        retryable: false,
      },
    };
  }

  const isAi = trimmed.includes('AI') || trimmed.includes('编程');
  const rootId = `n_root_${Math.abs(hashText(trimmed)) % 10000}`;
  const queryUrl = `https://www.zhihu.com/search?type=content&q=${encodeURIComponent(trimmed)}`;

  if (isAi) {
    return {
      ok: true,
      data: {
        isMock: true,
        overview:
          '围绕“编码提速是否等于项目交付提效”，先从衡量口径、长期维护成本与任务适用条件三个方向建立初始网络。',
        meta: { retrievedAt: nowIso(), sourceCoverage: 'summary' },
        graph: {
          rootId,
          nodes: [
            {
              id: rootId,
              type: 'question',
              title: trimmed,
              summary:
                '判断 AI 编程工具是否显著提效，需要把“个人局部代码产出”与“团队端到端交付效率”拆开评估。',
              domains: ['软件工程', '技术管理'],
              sourceIds: ['mock_src_ai_1'],
              state: 'disputed',
              blindSpot:
                '多数讨论只统计写代码时间，忽略了需求澄清、代码审查、集成测试与线上返工成本。',
            },
            {
              id: 'n_delivery_metric',
              type: 'concept',
              title: '代码产出 vs 端到端交付效率',
              summary:
                '软件工程的交付速度由整条研发流水线的瓶颈决定，单一编码环节提速未必线性缩短上线周期。',
              domains: ['软件工程'],
              sourceIds: ['mock_src_ai_1'],
              state: 'supported',
              blindSpot: '缺乏区分独立原型开发与大型多人协作项目的分层实证数据。',
            },
            {
              id: 'n_review_maint',
              type: 'claim',
              title: '代码审查与长期维护成本后移',
              summary:
                'AI 生成代码若缺乏严格约束，容易增加代码重复率与隐蔽边界缺陷，把成本转移给 Review 与后续重构。',
              domains: ['软件工程', '质量保障'],
              sourceIds: ['mock_src_ai_2'],
              state: 'limited',
              conditions: ['多人协作共享仓库', '自动化测试覆盖率不足'],
            },
            {
              id: 'n_task_cond',
              type: 'evidence',
              title: '适用条件：任务确定性与开发者经验',
              summary:
                '在样板代码、脚手架、单元测试等明确边界任务中收益清晰；在复杂系统架构演进中差异明显。',
              domains: ['实证研究'],
              sourceIds: ['mock_src_ai_2'],
              state: 'disputed',
            },
          ],
          edges: [
            {
              id: `e_${rootId}_delivery`,
              from: rootId,
              to: 'n_delivery_metric',
              relation: 'prerequisite',
              parentReason: '讨论“是否提效”前必须先界定效率的衡量口径。',
              rootReason: '厘清编码产出与端到端交付效率的区别，是解开原题争议的前提。',
              novelty: '引入全流程交付视角，避免把代码行数等同于真实研发生产力。',
              sourceIds: ['mock_src_ai_1'],
              state: 'supported',
            },
            {
              id: `e_${rootId}_maint`,
              from: rootId,
              to: 'n_review_maint',
              relation: 'challenges',
              parentReason: '从软件生命周期角度限制“写得更快即项目更快”的直观推论。',
              rootReason: '说明短期编码提速可能被后期评审与维护成本部分抵消。',
              novelty: '指出成本从“编写期”向“评审与维护期”转移的隐性机制。',
              sourceIds: ['mock_src_ai_2'],
              state: 'limited',
            },
            {
              id: `e_${rootId}_cond`,
              from: rootId,
              to: 'n_task_cond',
              relation: 'depends_on',
              parentReason: '工具收益高度依赖任务确定性与使用者的架构判断力。',
              rootReason: '解释为何不同团队对同一原问题给出截然不同的体感评价。',
              novelty: '将笼统立场争论转化为可核查的适用条件维度。',
              sourceIds: ['mock_src_ai_2'],
              state: 'disputed',
            },
          ],
          sources: [
            MOCK_CARDS[0].sources[0],
            {
              id: 'mock_src_ai_2',
              url: queryUrl,
              title: '【Mock 示例】团队引入 AI 编程半年后，代码评审与维护体验观察',
              author: null,
              kind: 'zhihu',
              access: 'summary',
              snippet: '初级任务提速显著，但资深工程师在代码审阅与架构一致性维护上投入增加。',
              retrievedAt: nowIso(),
            },
          ],
        },
      },
    };
  }

  // Generic dynamic topic generation (clearly marked mock) for any non-preset user input
  const slug = Math.abs(hashText(trimmed)) % 10000;
  const s1 = `mock_src_${slug}_1`;
  const s2 = `mock_src_${slug}_2`;

  return {
    ok: true,
    data: {
      isMock: true,
      overview: `已为非预设主题「${trimmed}」生成初始探索网络（Mock 样例），拆解核心定义、关键适用条件与潜在反例三个起点。`,
      meta: { retrievedAt: nowIso(), sourceCoverage: 'summary' },
      graph: {
        rootId,
        nodes: [
          {
            id: rootId,
            type: 'question',
            title: trimmed,
            summary: `围绕「${trimmed}」建立问题锚点，避免过早下单一结论，优先梳理核心概念、条件边界与跨学科视角。`,
            domains: ['核心主题'],
            sourceIds: [s1],
            state: 'disputed',
            blindSpot: '不同讨论者往往使用不同的衡量标准与时间尺度，需先统一评估口径。',
          },
          {
            id: `n_${slug}_def`,
            type: 'concept',
            title: '核心概念与衡量口径界定',
            summary: `厘清讨论「${trimmed.slice(0, 14)}」时最容易混淆的短期指标与长期系统影响。`,
            domains: ['概念前提'],
            sourceIds: [s1],
            state: 'supported',
            blindSpot: '缺少长期追踪样本来区分短期效应与长期均值回归。',
          },
          {
            id: `n_${slug}_cond`,
            type: 'claim',
            title: '结论成立的关键条件与边界',
            summary: '不同人群、资源约束或地域环境下，主流观点成立的前提存在显著分化。',
            domains: ['适用条件'],
            sourceIds: [s2],
            state: 'limited',
            conditions: ['样本代表性', '时间周期差异'],
          },
          {
            id: `n_${slug}_counter`,
            type: 'evidence',
            title: '易被忽略的隐性成本与反例视角',
            summary: '高赞直观经验常聚焦显性收益，而容易低估迁移成本、外部性或尾部风险。',
            domains: ['证据对照'],
            sourceIds: [s2],
            state: 'hypothesis',
          },
        ],
        edges: [
          {
            id: `e_${rootId}_def`,
            from: rootId,
            to: `n_${slug}_def`,
            relation: 'prerequisite',
            parentReason: '界定核心概念和衡量口径是分析原问题的前置步骤。',
            rootReason: '防止后续讨论因定义不一致导致鸡同鸭讲。',
            novelty: '将模糊问题拆解为可比较的评估维度。',
            sourceIds: [s1],
            state: 'supported',
          },
          {
            id: `e_${rootId}_cond`,
            from: rootId,
            to: `n_${slug}_cond`,
            relation: 'depends_on',
            parentReason: '原问题的答案强烈依赖具体场景条件。',
            rootReason: '帮助识别哪些观点只适用于特定前提而非放之四海而皆准。',
            novelty: '补充条件分化视角，替代非黑即白的站队。',
            sourceIds: [s2],
            state: 'limited',
          },
          {
            id: `e_${rootId}_counter`,
            from: rootId,
            to: `n_${slug}_counter`,
            relation: 'challenges',
            parentReason: '从隐性成本与反例维度检视主流结论的稳健性。',
            rootReason: '提醒在回答原问题时一并纳入潜在代价与不确定性。',
            novelty: '引入反向检验视角与待核实假设。',
            sourceIds: [s2],
            state: 'hypothesis',
          },
        ],
        sources: [
          {
            id: s1,
            url: queryUrl,
            title: `【Mock 示例】关于「${trimmed.slice(0, 18)}」的核心概念与讨论梳理`,
            author: '示例知乎答主（Mock）',
            kind: 'zhihu',
            access: 'summary',
            snippet: '注意：当前为前端开发 Mock 数据；接入成员 A 真实后端后将展示真实知乎问答来源。',
            retrievedAt: nowIso(),
          },
          {
            id: s2,
            url: queryUrl,
            title: `【Mock 示例】「${trimmed.slice(0, 18)}」的不同场景条件与反例观察`,
            author: null,
            kind: 'zhihu',
            access: 'summary',
            snippet: '实际效果因前提条件而异，仅凭个案经验难以得出普遍结论。',
            retrievedAt: nowIso(),
          },
        ],
      },
    },
  };
}

export async function mockExpandExploration(
  req: ExpandExplorationRequest,
  fault: SimulatedFault,
): Promise<ApiResponse<ExpandExplorationResponseData>> {
  await delay(460);
  const f = checkSimulatedFault(fault, 'expand');
  if (f) return f;

  if (fault === 'no_new_knowledge') {
    return {
      ok: true,
      data: {
        isMock: true,
        status: 'no_new_knowledge',
        nodes: [],
        edges: [],
        sources: [],
        weakSuggestions: [
          {
            topic: `与「${req.rootTopic.slice(0, 12)}」相关的历史背景演进`,
            reason: '检索到的资料与原题直接推理链较弱，建议另开独立探索以免干扰当前主线。',
            domains: ['背景延伸'],
          },
        ],
        message: '当前方向暂未找到相对已有图谱有增量价值的新关联，已保留原图（Mock 模拟）。',
      },
    };
  }

  const existingIds = new Set(req.existingNodes.map((n) => n.id));
  const queryUrl = `https://www.zhihu.com/search?type=content&q=${encodeURIComponent(req.rootTopic)}`;

  // Rich domain-specific patches for AI coding demo, plus repeatable dynamic patches for any node
  if (req.direction === 'lateral' && !existingIds.has('n_solow_paradox')) {
    const duplicateNode = req.existingNodes.find((n) => n.id === 'n_delivery_metric');
    return {
      ok: true,
      data: {
        isMock: true,
        status: 'expanded',
        nodes: [
          {
            id: 'n_solow_paradox',
            type: 'concept',
            title: '经济学：索洛生产率悖论',
            summary:
              '通用技术早期大规模投入未必立刻反映在整体生产率中，往往需要配套组织与流程重构后才逐步释放红利。',
            domains: ['经济学', '跨学科桥梁'],
            sourceIds: ['mock_src_solow'],
            state: 'supported',
            blindSpot: '需要核查研发团队的自动化测试与模块解耦水平是否已匹配 AI 生成速度。',
          },
          // Intentional duplicate stable ID when available to verify deduplication reuse!
          ...(duplicateNode
            ? [
                {
                  id: 'n_delivery_metric',
                  type: 'concept' as const,
                  title: duplicateNode.title,
                  summary: duplicateNode.summary,
                  domains: ['软件工程'],
                  sourceIds: ['mock_src_solow'],
                  state: 'supported' as const,
                },
              ]
            : []),
        ],
        edges: [
          {
            id: `e_${req.targetNodeId}_solow`,
            from: req.targetNodeId,
            to: 'n_solow_paradox',
            relation: 'explains',
            parentReason: '从经济学历史规律横向类比解释“局部工具提速但整体交付未同步跃升”。',
            rootReason:
              '帮助理解原始主题：当前争议可能反映了“工具先快、组织流程配套滞后”的阶段性现象。',
            novelty: '跨越到宏观经济学领域，引入“配套流程滞后期”关键解释变量。',
            sourceIds: ['mock_src_solow'],
            state: 'supported',
          },
        ],
        sources: [
          {
            id: 'mock_src_solow',
            url: queryUrl,
            title: '【Mock 示例】从索洛生产率悖论看新技术在企业落地的滞后效应',
            author: '示例宏观与技术史作者（Mock）',
            kind: 'zhihu',
            access: 'summary',
            snippet: '历史上电气化和计算机普及都经历了配套工作流重构后才体现显著生产率跃升。',
            retrievedAt: nowIso(),
          },
        ],
        weakSuggestions: [
          {
            topic: '罗伯特·索洛的经济增长模型历史背景',
            reason: '与当前原始主题直接关联较弱，但若对经济学史有兴趣可一键另开独立探索。',
            domains: ['经济学史'],
          },
        ],
      },
    };
  }

  if (
    (req.direction === 'vertical' || req.direction === 'blindspot') &&
    !existingIds.has('n_toc_bottleneck')
  ) {
    return {
      ok: true,
      data: {
        isMock: true,
        status: 'expanded',
        nodes: [
          {
            id: 'n_toc_bottleneck',
            type: 'concept',
            title: '约束理论（TOC）：非瓶颈优化加剧积压',
            summary:
              '在串行协作流水线中，如果瓶颈位于评审或测试环节，单纯加速上游产出不仅无法提升系统吞吐，反而造成队列拥堵。',
            domains: ['系统工程', '运筹学'],
            sourceIds: ['mock_src_toc'],
            state: 'supported',
            blindSpot: '需要实际观测团队 PR 排队等待时长与返工率前后对比数据。',
          },
        ],
        edges: [
          {
            id: `e_${req.targetNodeId}_toc`,
            from: req.targetNodeId,
            to: 'n_toc_bottleneck',
            relation: 'prerequisite',
            parentReason: '纵向拆解底层系统机制，解释为何局部加速反而增加整体协调摩擦。',
            rootReason: '直接回扣原问题：要实现整体提效，必须同步改造评审与验证瓶颈环节。',
            novelty: '补充“瓶颈转移与在制品积压”的具体因果机制。',
            sourceIds: ['mock_src_toc'],
            state: 'supported',
          },
        ],
        sources: [
          {
            id: 'mock_src_toc',
            url: queryUrl,
            title: '【Mock 示例】用约束理论分析研发协作中的局部优化陷阱',
            author: null,
            kind: 'zhihu',
            access: 'summary',
            snippet: '加速非瓶颈环节只会在下游审核节点形成更长的等待队列。',
            retrievedAt: nowIso(),
          },
        ],
        weakSuggestions: [],
      },
    };
  }

  // Subsequent rounds for arbitrary depth testing
  const round = req.existingNodes.length + 1;
  const newNodeId = `n_dyn_${req.direction}_${round}`;
  const srcId = `mock_src_dyn_${round}`;
  const isLat = req.direction === 'lateral';

  return {
    ok: true,
    data: {
      isMock: true,
      status: 'expanded',
      nodes: [
        {
          id: newNodeId,
          type: isLat ? 'concept' : 'evidence',
          title: isLat
            ? `跨领域视角 #${round}：激励机制与度量偏差`
            : `机制深入 #${round}：关键前提与证据核查`,
          summary: isLat
            ? '当组织用易于量化的局部指标替代真实目标时，容易触发古德哈特定律，导致指标好看但最终效果不及预期。'
            : '进一步检视该主张背后的样本范围与反事实对照，识别哪些结论仅有经验观察而缺乏系统验证。',
          domains: isLat ? ['行为经济学', '管理学'] : ['方法论', '证据核验'],
          sourceIds: [srcId],
          state: isLat ? 'supported' : 'limited',
          blindSpot: '仍需更多真实公开案例来验证该机制在中小规模场景下的边界。',
        },
      ],
      edges: [
        {
          id: `e_${req.targetNodeId}_${newNodeId}`,
          from: req.targetNodeId,
          to: newNodeId,
          relation: isLat ? 'explains' : 'depends_on',
          parentReason: isLat
            ? '从激励与度量机制横向补充当前节点的解释角度。'
            : '纵向追问当前节点结论成立所需的数据与前提条件。',
          rootReason: `帮助更全面理解「${req.rootTopic.slice(0, 18)}」：避免把单一局部指标当作最终答案。`,
          novelty: isLat
            ? '引入“指标扭曲（古德哈特定律）”跨学科解释视角。'
            : '明确区分经验直觉与可证伪证据之间的边界。',
          sourceIds: [srcId],
          state: isLat ? 'supported' : 'limited',
        },
      ],
      sources: [
        {
          id: srcId,
          url: queryUrl,
          title: `【Mock 示例】第 ${round} 轮按需扩展参考讨论`,
          author: isLat ? '示例跨学科作者（Mock）' : null,
          kind: 'zhihu',
          access: 'summary',
          snippet: '在复杂系统中，单一可量化指标往往无法完整反映长期真实收益。',
          retrievedAt: nowIso(),
        },
      ],
      weakSuggestions: [],
    },
  };
}

export async function mockRecapExploration(
  req: RecapExplorationRequest,
  fault: SimulatedFault,
): Promise<ApiResponse<RecapExplorationResponseData>> {
  await delay(300);
  if (fault === 'timeout' || fault === 'rate_limited' || fault === 'upstream_unavailable') {
    const f = checkSimulatedFault(fault, 'expand');
    if (f) return f;
  }

  const nonRoot = req.visitedNodes.filter((n) => n.title !== req.rootTopic);
  const visitedTitles = nonRoot.map((n) => n.title);
  const hasOnlySummary = req.sources.length > 0 && req.sources.every((s) => s.access === 'summary');

  return {
    ok: true,
    data: {
      isMock: true,
      summary: `围绕「${req.rootTopic}」，本次共实际阅读了 ${req.visitedNodes.length} 个已访问节点（严格排除未打开节点）。你通过 ${visitedTitles.join('、') || '初始节点'} 建立了对原题更立体的认识：在判断结论前需要先区分衡量口径、适用条件以及潜在的跨领域机制限制。`,
      keyTakeaways: [
        ...req.visitedEdges.slice(0, 3).map((e) => e.novelty),
        ...(req.visitedEdges.length === 0 ? ['已建立问题锚点并初步核对相关来源'] : []),
      ],
      openQuestions: [
        '当前已访问来源中仍缺少大规模长期追踪的实证对照数据，后续可继续按需深入。',
      ],
      sourceIds: req.sources.map((s) => s.id),
      evidenceNotice: hasOnlySummary
        ? `本次引用的 ${req.sources.length} 条材料均为搜索摘要级别，未核读原文全文。`
        : undefined,
    },
  };
}

function hashText(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i += 1) {
    h = (h * 31 + str.charCodeAt(i)) | 0;
  }
  return h;
}
