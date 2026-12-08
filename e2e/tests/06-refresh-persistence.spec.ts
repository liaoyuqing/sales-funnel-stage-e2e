import { expect, test } from '@playwright/test';
import { capture } from '../helpers/screenshot';
import { OPP_ID, advanceClock, historyOf, moveStage, resetScenario } from '../helpers/api';
import { cardIn, cardsIn, dragCardToStageAndWait } from '../helpers/drag';

test.describe('刷新后状态持久', () => {
  test.beforeEach(async ({ request }) => {
    await resetScenario(request);
  });

  test('推进到预约参观后刷新页面、重开标签页，阶段与历史均保持不变', async ({ page, context, request }) => {
    await moveStage(request, 'contacted');
    await moveStage(request, 'visit');
    await advanceClock(request, 12);

    await page.goto('/sales/funnel');
    await expect(cardsIn(page, 'visit')).toHaveCount(1);
    await expect(page.getByTestId('column-count-visit')).toHaveText('1');
    await expect(page.getByTestId('column-count-new')).toHaveText('0');

    await page.reload();
    await expect(cardsIn(page, 'visit')).toHaveCount(1);
    await expect(page.getByTestId('column-count-visit')).toHaveText('1');
    await expect(page.getByTestId(`dwell-${OPP_ID}`)).toContainText('12 小时');

    const secondPage = await context.newPage();
    await secondPage.goto('/sales/funnel');
    await expect(secondPage.locator('[data-card-id]')).toHaveAttribute('data-card-stage', 'visit');
    await secondPage.close();

    // 刷新后再次推进，历史在原有 2 条上继续累加
    await advanceClock(request, 2);
    await page.reload();
    const advance = await dragCardToStageAndWait(page, await cardIn(page, 'visit'), 'proposal');
    expect(advance.status()).toBe(200);
    await expect(cardsIn(page, 'proposal')).toHaveCount(1);
    await page.reload();
    await expect(cardsIn(page, 'proposal')).toHaveCount(1);
    expect(await historyOf(request)).toHaveLength(3);
    await capture(page, '06-after-reload');
  });
});
