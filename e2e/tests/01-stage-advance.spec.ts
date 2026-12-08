import { expect, test } from '@playwright/test';
import { capture } from '../helpers/screenshot';
import { OPP_ID, STAGE_PATH, advanceClock, historyOf, resetScenario } from '../helpers/api';
import { cardIn, cardsIn, dragCardToStage } from '../helpers/drag';

test.describe('AC1 阶段推进与阶段历史', () => {
  test.beforeEach(async ({ request }) => {
    await resetScenario(request);
  });

  test('拖拽推进「新线索 → 已联系 → 预约参观」，两次 PATCH 各写一条字段齐全的历史', async ({ page, request }) => {
    const patches: { path: string; body: Record<string, unknown> }[] = [];
    const statuses: number[] = [];
    page.on('request', (request_) => {
      if (request_.method() === 'PATCH' && request_.url().includes('/stage')) {
        patches.push({
          path: new URL(request_.url()).pathname,
          body: (request_.postDataJSON() ?? {}) as Record<string, unknown>,
        });
      }
    });
    page.on('response', (response) => {
      if (response.request().method() === 'PATCH' && response.url().includes('/stage')) {
        statuses.push(response.status());
      }
    });

    await page.goto('/sales/funnel');
    await expect(page.getByTestId('board-title')).toHaveText('招商漏斗看板');
    await expect(page.getByTestId('column-new')).toBeVisible();
    await expect(cardsIn(page, 'new')).toHaveCount(1);
    await capture(page, '01-board-initial');

    // 业务时钟拨快 5 小时：第一条历史的停留时长应为 5 小时
    await advanceClock(request, 5);
    await page.reload();
    await dragCardToStage(page, await cardIn(page, 'new'), 'contacted');
    await expect(cardsIn(page, 'contacted')).toHaveCount(1);
    await expect(cardsIn(page, 'new')).toHaveCount(0);
    await expect(page.getByTestId('toast')).toContainText('已推进至「已联系」');

    await advanceClock(request, 3);
    await page.reload();
    await dragCardToStage(page, await cardIn(page, 'contacted'), 'visit');
    await expect(cardsIn(page, 'visit')).toHaveCount(1);
    await expect(page.getByTestId('toast')).toContainText('已推进至「预约参观」');
    await capture(page, '01-board-advanced');

    // 每次推进都调用 PATCH /api/sales/opportunities/{id}/stage
    expect(patches).toHaveLength(2);
    expect(patches.map((patch) => patch.path)).toEqual([STAGE_PATH, STAGE_PATH]);
    expect(patches.map((patch) => patch.body.to_stage)).toEqual(['contacted', 'visit']);
    expect(statuses).toEqual([200, 200]);

    // 阶段历史条数 == 成功推进次数，且字段齐全
    const entries = await historyOf(request);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      from_stage: 'new',
      from_stage_name: '新线索',
      to_stage: 'contacted',
      to_stage_name: '已联系',
      operator_name: '顾问 A',
      dwell_seconds: 5 * 3600,
      reason: null,
    });
    expect(entries[1]).toMatchObject({
      from_stage: 'contacted',
      to_stage: 'visit',
      dwell_seconds: 3 * 3600,
      reason: null,
    });
    for (const entry of entries) {
      expect(entry.occurred_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
      expect(entry.operator_name).toBe('顾问 A');
    }

    // 详情弹窗按同一份数据渲染历史（前后阶段 / 操作人 / 时间 / 停留时长）
    await page.getByTestId(`history-link-${OPP_ID}`).click();
    const dialog = page.getByTestId('history-dialog');
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId('history-row')).toHaveCount(2);
    await expect(dialog).toContainText('新线索 → 已联系');
    await expect(dialog).toContainText('已联系 → 预约参观');
    await expect(dialog).toContainText('顾问 A');
    await expect(dialog).toContainText('5 小时 0 分');
    await capture(page, '01-history-dialog');
  });
});
