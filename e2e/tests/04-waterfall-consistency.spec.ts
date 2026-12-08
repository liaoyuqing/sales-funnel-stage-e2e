import fs from 'node:fs';
import { expect, test } from '@playwright/test';
import { capture } from '../helpers/screenshot';
import { funnel, moveStage, resetScenario, waterfall } from '../helpers/api';
import { cardsIn, dragBackWithReason } from '../helpers/drag';

test.describe('AC4 看板与商机瀑布流阶段一致', () => {
  test.beforeEach(async ({ request }) => {
    await resetScenario(request);
  });

  test('前进与回退后，看板卡片阶段与瀑布流接口返回阶段始终一致', async ({ page, request }) => {
    expect((await moveStage(request, 'contacted')).status()).toBe(200);
    expect((await moveStage(request, 'visit')).status()).toBe(200);

    await page.goto('/sales/funnel');
    await expect(cardsIn(page, 'visit')).toHaveCount(1);

    const board = await funnel(request);
    const feed = await waterfall(request);
    expect(board.cards).toHaveLength(1);
    expect(feed.total).toBe(1);
    expect(board.cards[0].stage).toBe('visit');
    expect(feed.items[0].stage).toBe('visit');
    expect(feed.items[0].waterfall_bucket).toBe(board.cards[0].stage);
    await expect(page.locator('[data-card-id]').first()).toHaveAttribute('data-card-stage', 'visit');

    // UI 回退 → 两侧同步为 contacted
    await dragBackWithReason(page, 'visit', 'contacted', '客户改期，先回到已联系继续跟进');
    await expect(cardsIn(page, 'contacted')).toHaveCount(1);
    const boardAfter = await funnel(request);
    const feedAfter = await waterfall(request);
    expect(boardAfter.cards[0].stage).toBe('contacted');
    expect(feedAfter.items[0].stage).toBe('contacted');
    await expect(page.locator('[data-card-id]').first()).toHaveAttribute('data-card-stage', 'contacted');

    fs.mkdirSync('docs/evidence', { recursive: true });
    fs.writeFileSync(
      'docs/evidence/04-stage-consistency.json',
      JSON.stringify(
        {
          captured_at: new Date().toISOString(),
          before: { board: board.cards[0].stage, waterfall: feed.items[0].stage },
          after: { board: boardAfter.cards[0].stage, waterfall: feedAfter.items[0].stage },
          sample: { board: board.cards[0], waterfall: feed.items[0] },
        },
        null,
        2,
      ),
      'utf8',
    );
    await capture(page, '04-board-after-rollback');
  });
});
