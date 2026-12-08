import type { APIRequestContext } from '@playwright/test';

export const OPP_ID = '6f1c2a10-0001-4a00-9000-000000002805';
export const STAGE_PATH = `/api/sales/opportunities/${OPP_ID}/stage`;

export interface HistoryRow {
  from_stage: string;
  from_stage_name: string;
  to_stage: string;
  to_stage_name: string;
  operator_name: string;
  occurred_at: string;
  dwell_seconds: number;
  reason: string | null;
}

export async function resetScenario(request: APIRequestContext): Promise<void> {
  const response = await request.post('/api/test/reset');
  if (!response.ok()) {
    throw new Error(`重置前置数据失败：${response.status()} ${await response.text()}`);
  }
}

export async function advanceClock(request: APIRequestContext, hours: number): Promise<string> {
  const response = await request.post('/api/test/clock', { data: { advance_hours: hours } });
  if (!response.ok()) {
    throw new Error(`拨动时钟失败：${response.status()} ${await response.text()}`);
  }
  return (await response.json()).now as string;
}

export async function moveStage(
  request: APIRequestContext,
  toStage: string,
  options: { reason?: string; fromStage?: string } = {},
) {
  return request.patch(STAGE_PATH, {
    data: {
      to_stage: toStage,
      from_stage: options.fromStage ?? null,
      reason: options.reason ?? null,
    },
  });
}

export async function historyOf(request: APIRequestContext): Promise<HistoryRow[]> {
  const response = await request.get(`/api/sales/opportunities/${OPP_ID}/history`);
  if (!response.ok()) throw new Error(`读取阶段历史失败：${response.status()}`);
  return (await response.json()).items as HistoryRow[];
}

export async function funnel(request: APIRequestContext) {
  const response = await request.get('/api/sales/funnel');
  if (!response.ok()) throw new Error(`读取看板失败：${response.status()}`);
  return (await response.json()) as {
    stages: { key: string; label: string; sla_days: number | null }[];
    cards: { id: string; stage: string; stage_name: string; is_overdue: boolean }[];
  };
}

export async function waterfall(request: APIRequestContext) {
  const response = await request.get('/api/sales/opportunities/waterfall');
  if (!response.ok()) throw new Error(`读取瀑布流失败：${response.status()}`);
  return (await response.json()) as {
    total: number;
    items: { id: string; stage: string; stage_name: string; waterfall_bucket: string }[];
  };
}

export async function outbox(request: APIRequestContext) {
  const response = await request.get('/api/test/outbox');
  if (!response.ok()) throw new Error(`读取 outbox 失败：${response.status()}`);
  return (await response.json()) as {
    total: number;
    items: {
      id: string;
      recipient_role: string;
      recipient_name: string;
      template: string;
      status: string;
      stage: string | null;
      overdue_seconds: number | null;
      created_at: string;
    }[];
  };
}

export async function opportunity(request: APIRequestContext) {
  const response = await request.get(`/api/sales/opportunities/${OPP_ID}`);
  if (!response.ok()) throw new Error(`读取商机失败：${response.status()}`);
  return (await response.json()).opportunity as {
    stage: string;
    stage_name: string;
    stage_entered_at: string;
    is_overdue: boolean;
  };
}
