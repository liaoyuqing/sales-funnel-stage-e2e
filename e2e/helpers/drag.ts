import { expect, type Locator, type Page, type Response } from '@playwright/test';

export function column(page: Page, stage: string): Locator {
  return page.locator(`[data-stage-column="${stage}"]`);
}

export function cardsIn(page: Page, stage: string): Locator {
  return column(page, stage).locator('[data-card-id]');
}

export async function cardIn(page: Page, stage: string): Promise<Locator> {
  const card = cardsIn(page, stage).first();
  await expect(card).toBeVisible();
  return card;
}

/**
 * 指针拖拽辅助函数：按住卡片中心偏上，分步移动到目标列中心后释放。
 * 被测看板用 pointerdown/pointermove/pointerup 实现拖拽，因此鼠标事件即可驱动。
 */
export async function dragCardToStage(page: Page, card: Locator, toStage: string): Promise<void> {
  await card.scrollIntoViewIfNeeded();
  const cardBox = await card.boundingBox();
  const targetBox = await column(page, toStage).boundingBox();
  if (!cardBox || !targetBox) {
    throw new Error(`无法定位卡片或目标列：${toStage}`);
  }

  const startX = cardBox.x + Math.min(cardBox.width / 2, 90);
  const startY = cardBox.y + 24;
  const endX = targetBox.x + targetBox.width / 2;
  const endY = targetBox.y + Math.min(targetBox.height / 2, 200);

  await page.mouse.move(startX, startY);
  await page.mouse.down();
  const steps = 14;
  for (let step = 1; step <= steps; step += 1) {
    await page.mouse.move(
      startX + ((endX - startX) * step) / steps,
      startY + ((endY - startY) * step) / steps,
    );
    await page.waitForTimeout(12);
  }
  await page.mouse.move(endX, endY);
  await expect(page.getByTestId('drag-ghost')).toBeVisible();
  await page.mouse.up();
}

/** 回退拖拽：拖到目标列后填写原因并保存。 */
export async function dragBackWithReason(
  page: Page,
  fromStage: string,
  toStage: string,
  reason: string,
): Promise<void> {
  await dragCardToStage(page, await cardIn(page, fromStage), toStage);
  const dialog = page.getByTestId('rollback-dialog');
  await expect(dialog).toBeVisible();
  await dialog.locator('textarea').fill(reason);
  await page.getByTestId('rollback-save').click();
  await expect(dialog).toBeHidden();
}
/**
 * 拖拽并等待后端阶段提交返回：视觉上卡片是乐观先动的，真正的阶段落库在 PATCH 返回之后，
 * 因此「推进后立刻刷新页面」的用例必须等 PATCH 完成，否则会读到尚未提交的旧阶段。
 */
export async function dragCardToStageAndWait(
  page: Page,
  card: Locator,
  toStage: string,
): Promise<Response> {
  const responsePromise = page.waitForResponse(
    (res) => res.url().includes('/stage') && res.request().method() === 'PATCH',
    { timeout: 15_000 },
  );
  await dragCardToStage(page, card, toStage);
  return responsePromise;
}
