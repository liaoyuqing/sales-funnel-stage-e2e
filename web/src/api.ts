export interface StageDef {
  key: string;
  label: string;
  sla_days: number | null;
}

export interface OppCard {
  id: string;
  org_id: string;
  site_id: string;
  title: string;
  contact_name: string;
  owner_name: string;
  stage: string;
  stage_name: string;
  stage_sla_days: number | null;
  stage_entered_at: string;
  stage_deadline_at: string | null;
  is_overdue: boolean;
  stage_elapsed_seconds: number;
  expected_amount_cents: number;
}

export interface HistoryEntry {
  id: string;
  opportunity_id: string;
  from_stage: string;
  from_stage_name: string;
  to_stage: string;
  to_stage_name: string;
  operator_name: string;
  occurred_at: string;
  dwell_seconds: number;
  reason: string | null;
}

export interface ReminderItem {
  id: string;
  opportunity_id: string;
  opportunity_title: string | null;
  stage: string | null;
  stage_label: string | null;
  deadline_at: string | null;
  overdue_seconds: number | null;
  template: string;
  channel: string;
  recipient_role: string;
  recipient_name: string;
  status: string;
  created_at: string;
  handled_at: string | null;
  handled_by: string | null;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  if (!response.ok) {
    let code = 'http_error';
    let message = `请求失败（HTTP ${response.status}）`;
    try {
      const body = (await response.json()) as { detail?: unknown };
      const detail = body.detail as { code?: string; message?: string } | string | undefined;
      if (typeof detail === 'string') {
        message = detail;
      } else if (detail) {
        code = detail.code ?? code;
        message = detail.message ?? message;
      }
    } catch {
      // 非 JSON 错误体，保留默认文案
    }
    throw new ApiError(response.status, code, message);
  }
  return (await response.json()) as T;
}

export interface StageMoveResult {
  opportunity: OppCard;
  history: HistoryEntry;
}

export const api = {
  funnel: () => request<{ stages: StageDef[]; cards: OppCard[]; generated_at: string }>('/api/sales/funnel'),
  clock: () => request<{ now: string; offset_seconds: number }>('/api/sales/clock'),
  history: (id: string) =>
    request<{ items: HistoryEntry[]; total: number }>(`/api/sales/opportunities/${id}/history`),
  moveStage: (id: string, toStage: string, fromStage: string, reason?: string) =>
    request<StageMoveResult>(`/api/sales/opportunities/${id}/stage`, {
      method: 'PATCH',
      body: JSON.stringify({ to_stage: toStage, from_stage: fromStage, reason: reason ?? null }),
    }),
  pendingReminders: () => request<{ items: ReminderItem[]; total: number }>('/api/sales/reminders/pending'),
  scanReminders: () =>
    request<{ scanned: number; created: number; duplicates: number; now: string }>('/api/sales/reminders/run', {
      method: 'POST',
    }),
  ackReminder: (id: string) =>
    request<{ item: ReminderItem }>(`/api/sales/reminders/${id}/ack`, { method: 'POST' }),
};
