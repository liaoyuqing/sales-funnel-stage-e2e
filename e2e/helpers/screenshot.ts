import type { Page } from '@playwright/test';

/**
 * 统一截图入口：先等待对话框淡入与 toast 稳定，再输出全页截图，避免证据图糊在半动画帧上。
 */
export async function capture(page: Page, name: string): Promise<void> {
  await page.waitForTimeout(320);
  await page.screenshot({ path: `docs/evidence/${name}.png`, fullPage: true });
}