import { expect, test } from '@playwright/test';
import { capture } from '../helpers/screenshot';
import { historyOf, moveStage, opportunity, resetScenario } from '../helpers/api';
import { cardIn, cardsIn, dragCardToStage } from '../helpers/drag';

test.describe('AC2 跳级拖拽被拒绝', () => {
  test.beforeEach(async ({ request }) => {
    await resetScenario(request);
  });

  test('从「预约参观」直接拖到「合同」返回 409，卡片回到原列并提示需先完成报价', async ({ page, request }) => {
    expect((await moveStage(request, 'contacted')).status()).toBe(200);
    expect((await moveStage(request, 'visit')).status()).toBe(200);

    await page.goto('/sales/funnel');
    await expect(cardsIn(page, 'visit')).toHaveCount(1);
    await expect(cardsIn(page, 'contract')).toHaveCount(0);

    const responsePromise = page.waitForResponse(
      (response) => response.request().method() === 'PATCH' && response.url().includes('/stage'),
    );
    await dragCardToStage(page, await cardIn(page, 'visit'), 'contract');
    const response = await responsePromise;

    expect([409, 422]).toContain(response.status());
    const payload = await response.json();
    expect(payload.detail.code).toBe('stage_skip_forbidden');
    expect(payload.detail.message).toContain('需先完成');
    expect(payload.detail.message).toContain('方案报价');
    expect(payload.detail.required_stage).toBe('proposal');

    // 卡片回到原列，合同列仍为空
    await expect(cardsIn(page, 'visit')).toHaveCount(1);
    await expect(cardsIn(page, 'contract')).toHaveCount(0);
    await expect(page.getByTestId('toast')).toHaveAttribute('data-tone', 'error');
    await expect(page.getByTestId('toast')).toContainText('需先完成「方案报价」阶段');
    await capture(page, '02-skip-rejected');

    // 被拒绝的拖拽不写历史、不改阶段
    expect(await historyOf(request)).toHaveLength(2);
    expect((await opportunity(request)).stage).toBe('visit');
  });

  test('看板不提供跨列捷径：拖到合同后再拖回预约参观也保持原状', async ({ page, request }) => {
    expect((await moveStage(request, 'contacted')).status()).toBe(200);
    expect((await moveStage(request, 'visit')).status()).toBe(200);
    await page.goto('/sales/funnel');

    await dragCardToStage(page, await cardIn(page, 'visit'), 'contract');
    await expect(page.getByTestId('toast')).toHaveAttribute('data-tone', 'error');
    await expect(cardsIn(page, 'visit')).toHaveCount(1);
    expect((await opportunity(request)).stage).toBe('visit');
  });
});
