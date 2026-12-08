import { expect, test } from '@playwright/test';
import { capture } from '../helpers/screenshot';
import { OPP_ID, advanceClock, moveStage, opportunity, outbox, resetScenario } from '../helpers/api';
import { cardsIn } from '../helpers/drag';

const VISIT_SLA_HOURS = 7 * 24;

test.describe('AC3 阶段超时提醒', () => {
  test.beforeEach(async ({ request }) => {
    await resetScenario(request);
  });

  test('预约参观超时 1 小时后提醒任务写入 outbox 恰 1 条，收件人为运营主管', async ({ page, request }) => {
    expect((await moveStage(request, 'contacted')).status()).toBe(200);
    expect((await moveStage(request, 'visit')).status()).toBe(200);
    const enteredAt = (await opportunity(request)).stage_entered_at;

    // 拨到「预约参观」时限后 1 小时
    const now = await advanceClock(request, VISIT_SLA_HOURS + 1);
    expect(now > enteredAt).toBe(true);

    await page.goto('/sales/funnel');
    await expect(cardsIn(page, 'visit')).toHaveCount(1);
    await expect(page.getByTestId(`overdue-tag-${OPP_ID}`)).toBeVisible();
    await expect(page.getByTestId('reminder-count')).toHaveText('0');

    await page.getByTestId('reminder-bell').click();
    await expect(page.getByTestId('reminder-panel')).toBeVisible();
    await expect(page.getByTestId('reminder-empty')).toBeVisible();

    // 提醒任务由运营主管在工作台手动触发（定时任务与手动触发同一入口）
    await page.getByTestId('reminder-scan').click();
    await expect(page.getByTestId('reminder-count')).toHaveText('1');
    await expect(page.getByTestId('reminder-item')).toHaveCount(1);
    await expect(page.getByTestId('reminder-item')).toContainText('运营主管');
    await capture(page, '03-timeout-reminder');

    const messages = await outbox(request);
    expect(messages.total).toBe(1);
    expect(messages.items[0]).toMatchObject({
      recipient_role: '运营主管',
      recipient_name: '运营主管',
      template: 'sales_stage_overdue',
      status: 'pending',
      stage: 'visit',
    });
    expect(messages.items[0].overdue_seconds).toBe(3600);

    // 重复执行幂等：不新增第二条
    const secondRun = await request.post('/api/sales/reminders/run');
    const secondPayload = await secondRun.json();
    expect(secondPayload.created).toBe(0);
    expect(secondPayload.duplicates).toBe(1);
    expect((await outbox(request)).total).toBe(1);

    // 处理提醒后提醒从工作台消失，outbox 状态变为 handled
    await page.getByTestId('reminder-ack').click();
    await expect(page.getByTestId('reminder-count')).toHaveText('0');
    await expect(page.getByTestId('reminder-empty')).toBeVisible();
    const handled = await outbox(request);
    expect(handled.items[0].status).toBe('handled');
    await capture(page, '03-reminder-handled');
  });

  test('未超时前提醒任务不产生 outbox 记录', async ({ page, request }) => {
    expect((await moveStage(request, 'contacted')).status()).toBe(200);
    expect((await moveStage(request, 'visit')).status()).toBe(200);
    await advanceClock(request, VISIT_SLA_HOURS - 1);

    await page.goto('/sales/funnel');
    await expect(page.getByTestId(`overdue-tag-${OPP_ID}`)).toHaveCount(0);
    await page.getByTestId('reminder-bell').click();
    await page.getByTestId('reminder-scan').click();
    await expect(page.getByTestId('reminder-count')).toHaveText('0');
    expect((await outbox(request)).total).toBe(0);
  });
});
