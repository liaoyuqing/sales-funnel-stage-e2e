/**
 * 逐条 AC 取证脚本：直接驱动真实后端接口，把每条验收标准的关键返回值打印成 JSON。
 * 用法：先启动被测服务（ENABLE_TEST_API=1），再 node scripts/ac-evidence.mjs [baseUrl]
 */
import { writeFileSync } from 'node:fs';

const BASE = process.argv[2] ?? process.env.BASE_URL ?? 'http://127.0.0.1:8010';
const OPP = '6f1c2a10-0001-4a00-9000-000000002805';

async function call(method, path, body) {
  const response = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  return { status: response.status, payload };
}

const evidence = {};

await call('POST', '/api/test/reset');
evidence.database = (await call('GET', '/api/test/db-info')).payload;

// AC1：两次成功推进 → 阶段历史 2 条，停留时长按业务时钟精确计算
const first = await call('PATCH', `/api/sales/opportunities/${OPP}/stage`, { to_stage: 'contacted', from_stage: 'new' });
await call('POST', '/api/test/clock', { advance_hours: 5 });
const second = await call('PATCH', `/api/sales/opportunities/${OPP}/stage`, { to_stage: 'visit', from_stage: 'contacted' });
await call('POST', '/api/test/clock', { advance_hours: 3 });
const history = await call('GET', `/api/sales/opportunities/${OPP}/history`);
evidence.AC1 = {
  patch_statuses: [first.status, second.status],
  history_total: history.payload.total,
  entries: history.payload.items.map((item) => ({
    from: item.from_stage,
    to: item.to_stage,
    operator: item.operator_name,
    occurred_at: item.occurred_at,
    dwell_seconds: item.dwell_seconds,
    reason: item.reason,
  })),
};

// AC2：跳级拖拽 → 409，失败不写历史、不改阶段
const skip = await call('PATCH', `/api/sales/opportunities/${OPP}/stage`, { to_stage: 'contract', from_stage: 'visit' });
const afterSkip = await call('GET', `/api/sales/opportunities/${OPP}`);
evidence.AC2 = {
  status: skip.status,
  code: skip.payload.detail.code,
  message: skip.payload.detail.message,
  required_stage: skip.payload.detail.required_stage,
  stage_after: afterSkip.payload.opportunity.stage,
  history_total_after: (await call('GET', `/api/sales/opportunities/${OPP}/history`)).payload.total,
};

// AC3：拨到预约参观时限后 1 小时（进入本阶段已过 3 小时，补 7 天少 3 小时再加 1 小时）→ 提醒任务恰好 1 条，重复执行幂等
await call('POST', '/api/test/clock', { advance_hours: 7 * 24 - 3 + 1 });
const run1 = await call('POST', '/api/sales/reminders/run');
const run2 = await call('POST', '/api/sales/reminders/run');
const outbox = await call('GET', '/api/test/outbox');
evidence.AC3 = {
  run1: run1.payload,
  run2: run2.payload,
  outbox_total: outbox.payload.total,
  message: outbox.payload.items[0],
};

// AC4：看板与瀑布流共用阶段引擎，阶段一致（含回退后）
const board = await call('GET', '/api/sales/funnel');
const waterfall = await call('GET', '/api/sales/opportunities/waterfall');
const rollback = await call('PATCH', `/api/sales/opportunities/${OPP}/stage`, { to_stage: 'contacted', from_stage: 'visit', reason: '客户改期，先回到已联系继续跟进' });
const boardAfter = await call('GET', '/api/sales/funnel');
const waterfallAfter = await call('GET', '/api/sales/opportunities/waterfall');
evidence.AC4 = {
  board_stage: board.payload.cards[0].stage,
  waterfall_stage: waterfall.payload.items[0].stage,
  rollback_status: rollback.status,
  board_stage_after_rollback: boardAfter.payload.cards[0].stage,
  waterfall_stage_after_rollback: waterfallAfter.payload.items[0].stage,
};

// 回退原因缺失 → 422，且不写历史
const noReason = await call('PATCH', `/api/sales/opportunities/${OPP}/stage`, { to_stage: 'new' });
const detail = noReason.payload?.detail ?? {};
evidence.rollback_guard = {
  status: noReason.status,
  code: detail.code,
  message: detail.message,
  history_total: (await call('GET', `/api/sales/opportunities/${OPP}/history`)).payload.total,
};

const text = JSON.stringify(evidence, null, 2);
console.log(text);
if (process.argv[3]) {
  writeFileSync(process.argv[3], text + '\n', 'utf8');
}
