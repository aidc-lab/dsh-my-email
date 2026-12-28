import { AI_PROMPT_VERSION, nowMs, textToHtml } from './util.js'

const HOUR = 60 * 60 * 1000
const DEMO_SENDER = { name: '林晓', email: 'demo@myemail.local' }

function baseMessage({ id, messageId, inReplyTo = null, references = [], subject, from, to, cc = [], bcc = [], date, seen = false, direction, body, isBulk = false, hasAttachments = false }) {
  const sender = direction === 'out' ? DEMO_SENDER : from
  return {
    id,
    messageId,
    inReplyTo,
    references,
    subject,
    sender,
    replyTo: [],
    to: direction === 'out' ? to : [{ ...DEMO_SENDER }],
    cc,
    bcc,
    date,
    seen: direction === 'out' ? true : seen,
    direction,
    snippet: body.replace(/\s+/g, ' ').slice(0, 220),
    bodyText: body,
    bodyHtml: textToHtml(body),
    hasAttachments,
    isBulk,
    rawSize: Buffer.byteLength(body, 'utf8'),
    flags: [],
  }
}

export function buildDemoSeed() {
  const now = nowMs()
  const at = hours => now - Math.round(hours * HOUR)

  const wang = { name: '王敏', email: 'wangmin@northstar.example' }
  const li = { name: '李雷', email: 'lilei@northstar.example' }
  const chen = { name: '陈晨', email: 'chenchen@friends.example' }
  const github = { name: 'GitHub', email: 'notifications@github.com' }
  const clinic = { name: '和睦健康', email: 'health@clinic.example' }
  const finance = { name: '财务部 · 周宁', email: 'finance@northstar.example' }
  const landlord = { name: '张阿姨', email: 'zhang@landlord.example' }
  const promo = { name: '山野户外', email: 'promo@outdoor.example' }

  const budgetBody1 = '林晓，你好：\n\n附件是 Q3 市场预算的第三版，已按上周评审意见调整了投放节奏。请确认 9 月 15 日前能否锁定第一阶段的 42 万元预算，财务需要在本周五前完成立项。\n\n另外，华东区的线下活动预算我建议单独列项，你觉得是否可行？\n\n谢谢！\n王敏'
  const budgetBody2 = '收到，我先核对一下华东区活动的明细，今天下班前回复你。\n\n林晓'
  const budgetBody3 = '补充一下：如果今天确认，财务可以走加急流程，截止时间是今天 18:00。请直接在邮件里回复能否锁定 42 万即可。\n\n王敏'

  const reviewBody1 = '林晓，评审记录整理好了。整体方向没问题，但有两个点想请你确认：\n\n1. 首屏的数据看板是否保留？\n2. 空状态文案需要产品同学定稿。\n\n如果方便，请在今天下班前回复，我整理进评审结论。\n\n李雷'
  const reviewBody2 = '收到，我看一下看板部分的方案，稍后回复你。\n\n林晓'
  const reviewBody3 = '提醒一下：看板部分如果今天不能决定，我就先按“保留但默认折叠”写进结论了。空状态文案我这边可以先找产品确认。\n\n李雷'

  const rideBody1 = '这周六天气不错，我整理了两条骑行路线：\n\nA. 环湖线 35km，平路为主，适合轻松骑；\nB. 山脊线 52km，爬升 800m，风景更好。\n\n大家有空的话在群里投个票，不着急，周四前告诉我即可。\n\n陈晨'
  const rideBody2 = '目前环湖线票数领先，我周六早上 8 点在湖边公园南门等大家。想去的同学直接来就行，不用单独回复我。\n\n陈晨'

  const healthBody = '您预约的年度体检已确认，时间为 1 月 8 日上午 9:30，地点为和睦健康中心二楼。请提前 15 分钟到达并携带身份证。如需改期，请提前 24 小时致电我们。'
  const ciBody = 'All checks have passed for dsh-my-email (main).\n\nBuild #2481: success\nTests: 48 passed\nDuration: 1m 42s\n\nYou are receiving this because you are watching this repository. Unsubscribe from these notifications.'
  const promoBody = '双十二年终回馈，全场户外装备满 300 减 50，冲锋衣、露营灯、登山杖低至 6 折。活动仅限三天，点击查看全部优惠。'
  const financeBody = '林晓，你好：\n\n你提交的第四季度团建报销单（金额 2,680 元）已审核通过，款项将于 3 个工作日内打至工资卡。电子回单见附件，如有疑问请联系财务部。\n\n周宁'
  const rentBody = '张阿姨您好：\n\n关于续租的事，我和家人商量过了，打算继续租住到明年年底。续租意向书我这周签好后交给您，租金按原合同约定执行。\n\n林晓'

  const threads = [
    {
      threadData: { id: 'thr_demo_budget', subject: 'Q3 预算确认：请今天下班前回复', folder: 'inbox', starred: true, latestAt: at(2), firstAt: at(52) },
      labels: ['工作', '财务'],
      messages: [
        baseMessage({ id: 'msg_demo_budget_1', messageId: 'demo-budget-1@myemail.local', subject: 'Q3 预算确认：请今天下班前回复', from: wang, to: [{ ...DEMO_SENDER }], date: at(52), seen: true, direction: 'in', body: budgetBody1 }),
        baseMessage({ id: 'msg_demo_budget_2', messageId: 'demo-budget-2@myemail.local', inReplyTo: 'demo-budget-1@myemail.local', references: ['demo-budget-1@myemail.local'], subject: 'Re: Q3 预算确认：请今天下班前回复', from: DEMO_SENDER, to: [wang], date: at(26), direction: 'out', body: budgetBody2 }),
        baseMessage({ id: 'msg_demo_budget_3', messageId: 'demo-budget-3@myemail.local', inReplyTo: 'demo-budget-2@myemail.local', references: ['demo-budget-1@myemail.local', 'demo-budget-2@myemail.local'], subject: 'Re: Q3 预算确认：请今天下班前回复', from: wang, to: [{ ...DEMO_SENDER }], date: at(2), seen: false, direction: 'in', body: budgetBody3 }),
      ],
      attachments: [{ id: 'att_demo_budget', messageId: 'msg_demo_budget_1', filename: 'Q3预算_v3.xlsx', contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', size: Buffer.byteLength('演示附件：Q3 市场预算第三版（演示数据，不含真实内容）', 'utf8'), content: Buffer.from('演示附件：Q3 市场预算第三版（演示数据，不含真实内容）', 'utf8') }],
      analysis: {
        aiStatus: 'ready', aiBucket: 'action', aiNeedsReply: true, aiPriority: 'p1', aiConfidence: 0.94,
        aiOneLine: 'Q3 预算第三版待你确认：今天 18:00 前回复能否锁定第一阶段 42 万元。',
        aiPoints: [
          { text: 'Q3 市场预算第三版已按上周评审意见调整投放节奏，财务需要本周五前完成立项。', messageId: 'msg_demo_budget_1', quote: '请确认 9 月 15 日前能否锁定第一阶段的 42 万元预算，财务需要在本周五前完成立项。' },
          { text: '华东区线下活动预算建议单独列项，需要你确认是否可行。', messageId: 'msg_demo_budget_1', quote: '华东区的线下活动预算我建议单独列项，你觉得是否可行？' },
          { text: '今天确认可走财务加急流程，截止时间为今天 18:00。', messageId: 'msg_demo_budget_3', quote: '如果今天确认，财务可以走加急流程，截止时间是今天 18:00。' },
        ],
        aiActions: [
          { text: '回复王敏，确认能否锁定 Q3 第一阶段 42 万元预算', messageId: 'msg_demo_budget_3', quote: '请直接在邮件里回复能否锁定 42 万即可。', dueAt: new Date(now + 6 * HOUR).toISOString() },
          { text: '确认华东区线下活动预算是否单独列项', messageId: 'msg_demo_budget_1', quote: '华东区的线下活动预算我建议单独列项，你觉得是否可行？', dueAt: null },
        ],
      },
    },
    {
      threadData: { id: 'thr_demo_review', subject: '设计评审意见：首页改版方案', folder: 'inbox', latestAt: at(2.4), firstAt: at(11) },
      labels: ['工作'],
      messages: [
        baseMessage({ id: 'msg_demo_review_1', messageId: 'demo-review-1@myemail.local', subject: '设计评审意见：首页改版方案', from: li, to: [{ ...DEMO_SENDER }], date: at(11), seen: true, direction: 'in', body: reviewBody1 }),
        baseMessage({ id: 'msg_demo_review_2', messageId: 'demo-review-2@myemail.local', inReplyTo: 'demo-review-1@myemail.local', references: ['demo-review-1@myemail.local'], subject: 'Re: 设计评审意见：首页改版方案', from: DEMO_SENDER, to: [li], date: at(9), direction: 'out', body: reviewBody2 }),
        baseMessage({ id: 'msg_demo_review_3', messageId: 'demo-review-3@myemail.local', inReplyTo: 'demo-review-2@myemail.local', references: ['demo-review-1@myemail.local', 'demo-review-2@myemail.local'], subject: 'Re: 设计评审意见：首页改版方案', from: li, to: [{ ...DEMO_SENDER }], date: at(2.4), seen: false, direction: 'in', body: reviewBody3 }),
      ],
      analysis: {
        aiStatus: 'ready', aiBucket: 'action', aiNeedsReply: true, aiPriority: 'p2', aiConfidence: 0.91,
        aiOneLine: '设计评审还剩首屏数据看板去留待你确认，李雷今天下班前等答复。',
        aiPoints: [
          { text: '整体方案方向通过，但需要你确认首屏数据看板是否保留。', messageId: 'msg_demo_review_1', quote: '首屏的数据看板是否保留？' },
          { text: '空状态文案由产品同学定稿，李雷可以先推进。', messageId: 'msg_demo_review_3', quote: '空状态文案我这边可以先找产品确认。' },
          { text: '如今天无法决定，李雷会先按“保留但默认折叠”写入结论。', messageId: 'msg_demo_review_3', quote: '看板部分如果今天不能决定，我就先按“保留但默认折叠”写进结论了。' },
        ],
        aiActions: [
          { text: '回复李雷：首屏数据看板是否保留', messageId: 'msg_demo_review_3', quote: '看板部分如果今天不能决定，我就先按“保留但默认折叠”写进结论了。', dueAt: new Date(now + 6 * HOUR).toISOString() },
        ],
      },
    },
    {
      threadData: { id: 'thr_demo_ride', subject: '周末骑行路线投票', folder: 'inbox', latestAt: at(22), firstAt: at(70) },
      labels: ['个人'],
      messages: [
        baseMessage({ id: 'msg_demo_ride_1', messageId: 'demo-ride-1@myemail.local', subject: '周末骑行路线投票', from: chen, to: [{ ...DEMO_SENDER }], date: at(70), seen: true, direction: 'in', body: rideBody1 }),
        baseMessage({ id: 'msg_demo_ride_2', messageId: 'demo-ride-2@myemail.local', subject: 'Re: 周末骑行路线投票', from: chen, to: [{ ...DEMO_SENDER }], date: at(22), seen: false, direction: 'in', body: rideBody2 }),
      ],
      analysis: {
        aiStatus: 'ready', aiBucket: 'low_priority', aiNeedsReply: false, aiPriority: 'p3', aiConfidence: 0.89,
        aiOneLine: '周末骑行定在周六早上 8 点湖边公园南门，环湖线 35km，想去直接到场即可。',
        aiPoints: [
          { text: '骑行路线投票结果：环湖线 35km 领先，平路为主。', messageId: 'msg_demo_ride_2', quote: '目前环湖线票数领先，我周六早上 8 点在湖边公园南门等大家。' },
          { text: '无需单独回复，想参加直接到集合点即可。', messageId: 'msg_demo_ride_2', quote: '想去的同学直接来就行，不用单独回复我。' },
        ],
        aiActions: [],
      },
    },
    {
      threadData: { id: 'thr_demo_health', subject: '年度体检预约确认', folder: 'inbox', latestAt: at(8), firstAt: at(8) },
      labels: ['个人'],
      messages: [
        baseMessage({ id: 'msg_demo_health_1', messageId: 'demo-health-1@myemail.local', subject: '年度体检预约确认', from: clinic, to: [{ ...DEMO_SENDER }], date: at(8), seen: false, direction: 'in', body: healthBody }),
      ],
      analysis: {
        aiStatus: 'ready', aiBucket: 'informational', aiNeedsReply: false, aiPriority: 'p3', aiConfidence: 0.93,
        aiOneLine: '年度体检已确认：1 月 8 日 9:30，提前 15 分钟到场并携带身份证。',
        aiPoints: [
          { text: '体检时间为 1 月 8 日上午 9:30，地点在和睦健康中心二楼。', messageId: 'msg_demo_health_1', quote: '时间为 1 月 8 日上午 9:30，地点为和睦健康中心二楼。' },
          { text: '如需改期，需要提前 24 小时致电。', messageId: 'msg_demo_health_1', quote: '如需改期，请提前 24 小时致电我们。' },
        ],
        aiActions: [],
      },
    },
    {
      threadData: { id: 'thr_demo_ci', subject: 'CI passed for dsh-my-email (main)', folder: 'inbox', latestAt: at(5), firstAt: at(5), isBulk: true },
      labels: [],
      messages: [
        baseMessage({ id: 'msg_demo_ci_1', messageId: 'demo-ci-1@myemail.local', subject: 'CI passed for dsh-my-email (main)', from: github, to: [{ ...DEMO_SENDER }], date: at(5), seen: false, direction: 'in', body: ciBody, isBulk: true }),
      ],
      attachments: [],
      analysis: { aiStatus: 'skipped', aiBucket: null, aiNeedsReply: null, aiPriority: null, aiConfidence: null, aiOneLine: null, aiPoints: [], aiActions: [] },
    },
    {
      threadData: { id: 'thr_demo_rent', subject: '给房东的续租说明', folder: 'sent', latestAt: at(30), firstAt: at(30) },
      labels: ['个人'],
      messages: [
        baseMessage({ id: 'msg_demo_rent_1', messageId: 'demo-rent-1@myemail.local', subject: '给房东的续租说明', from: DEMO_SENDER, to: [landlord], date: at(30), direction: 'out', body: rentBody }),
      ],
      attachments: [],
      analysis: { aiStatus: 'none', aiBucket: null, aiNeedsReply: null, aiPriority: null, aiConfidence: null, aiOneLine: null, aiPoints: [], aiActions: [] },
    },
    {
      threadData: { id: 'thr_demo_finance', subject: '第四季度团建报销已通过', folder: 'archive', latestAt: at(72), firstAt: at(72) },
      labels: ['工作', '财务'],
      messages: [
        baseMessage({ id: 'msg_demo_finance_1', messageId: 'demo-finance-1@myemail.local', subject: '第四季度团建报销已通过', from: finance, to: [{ ...DEMO_SENDER }], date: at(72), seen: true, direction: 'in', body: financeBody }),
      ],
      attachments: [{ id: 'att_demo_finance', messageId: 'msg_demo_finance_1', filename: '报销电子回单.pdf', contentType: 'application/pdf', size: Buffer.byteLength('演示附件：第四季度团建报销电子回单（演示数据）', 'utf8'), content: Buffer.from('演示附件：第四季度团建报销电子回单（演示数据）', 'utf8') }],
      analysis: {
        aiStatus: 'ready', aiBucket: 'informational', aiNeedsReply: false, aiPriority: 'p3', aiConfidence: 0.92,
        aiOneLine: '第四季度团建报销 2,680 元已审核通过，预计 3 个工作日内到账。',
        aiPoints: [
          { text: '报销单金额 2,680 元已通过审核，款项 3 个工作日内到工资卡。', messageId: 'msg_demo_finance_1', quote: '你提交的第四季度团建报销单（金额 2,680 元）已审核通过，款项将于 3 个工作日内打至工资卡。' },
        ],
        aiActions: [],
      },
    },
    {
      threadData: { id: 'thr_demo_promo', subject: '双十二年终回馈：户外装备满减', folder: 'trash', latestAt: at(55), firstAt: at(55) },
      labels: [],
      messages: [
        baseMessage({ id: 'msg_demo_promo_1', messageId: 'demo-promo-1@myemail.local', subject: '双十二年终回馈：户外装备满减', from: promo, to: [{ ...DEMO_SENDER }], date: at(55), seen: true, direction: 'in', body: promoBody, isBulk: true }),
      ],
      attachments: [],
      analysis: { aiStatus: 'skipped', aiBucket: null, aiNeedsReply: null, aiPriority: null, aiConfidence: null, aiOneLine: null, aiPoints: [], aiActions: [] },
    },
  ]

  const account = {
    id: 'acc_demo',
    name: '演示邮箱',
    email: 'demo@myemail.local',
    color: '#3f6f96',
    provider: 'demo',
    username: 'demo@myemail.local',
    senderName: '林晓',
    isDemo: true,
    imapHost: '',
    imapPort: null,
    imapSecure: true,
    smtpHost: '',
    smtpPort: null,
    smtpSecure: true,
  }

  const drafts = [{
    id: 'drf_demo_ride',
    accountId: 'acc_demo',
    kind: 'new',
    to: [{ name: '陈晨', email: 'chenchen@friends.example' }],
    cc: [],
    bcc: [],
    subject: '周末骑行集合点确认',
    bodyText: '陈晨，你好：\n\n周六的骑行我参加，8 点湖边公园南门见。\n\n林晓',
    aiGenerated: false,
  }]

  return { account, threads, drafts, promptVersion: AI_PROMPT_VERSION }
}
