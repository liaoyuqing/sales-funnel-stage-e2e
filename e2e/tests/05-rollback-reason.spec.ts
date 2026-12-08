import { expect, test } from '@playwright/test';
import { capture } from '../helpers/screenshot';
import { STAGE_PATH, historyOf, moveStage, resetScenario } from '../helpers/api';
import { cardIn, cardsIn, dragCardToStage } from '../helpers/drag';

test.describe('回退阶段必须填写原因', () => {
  test.beforeEach(async ({ request }) => {
    await resetScenario(request);
    expect((await moveStage(request, 'contacted')).status()).toBe(200);
    expect((await moveStage(request, 'visit')).status()).toBe(200);
  });

  test('未填原因时无法保存，填写后保存成功并写入历史', async ({ page, request }) => {
    const patchCalls: string[] = [];
    page.on('request', (request_) => {
      if (request_.method() === 'PATCH' && request_.url().includes('/stage')) {
        patchCalls.push(request_.url());
      }
    });

    await page.goto('/sales/funnel');
    await dragCardToStage(page, await cardIn(page, 'visit'), 'contacted');

    const dialog = page.getByTestId('rollback-dialog');
    await expect(dialog).toBeVisible();
    const saveButton = page.getByTestId('rollback-save');
    await expect(saveButton).toBeDisabled();

    // 禁用态点击不触发请求，弹窗保持打开；用 DOM 点击避免弹窗淡入动画期间的定位抖动
    await saveButton.evaluate((node) => (node as HTMLButtonElement).click());
    await expect(dialog).toBeVisible();
    expect(patchCalls).toHaveLength(0);

    // 纯空格仍视为未填写
    await dialog.locator('textarea').fill('   ');
    await expect(saveButton).toBeDisabled();
    await capture(page, '05-rollback-empty-reason');

    // 绕过前端直接调接口同样返回 422
    const rejected = await request.patch(STAGE_PATH, { data: { to_stage: 'contacted' } });
    expect(rejected.status()).toBe(422);
    expect((await rejected.json()).detail.code).toBe('rollback_reason_required');
    expect(await historyOf(request)).toHaveLength(2);

    await dialog.locator('textarea').fill('客户改期，先回到已联系继续跟进');
    await expect(saveButton).toBeEnabled();
    await saveButton.scrollIntoViewIfNeeded();
    await saveButton.click();
    await expect(dialog).toBeHidden();
    await expect(cardsIn(page, 'contacted')).toHaveCount(1);
    await expect(page.getByTestId('toast')).toContainText('已回退至「已联系」');

    const entries = await historyOf(request);
    expect(entries).toHaveLength(3);
    expect(entries[2]).toMatchObject({
      from_stage: 'visit',
      to_stage: 'contacted',
      reason: '客户改期，先回到已联系继续跟进',
      operator_name: '顾问 A',
    });
    await capture(page, '05-rollback-saved');
  });
});
