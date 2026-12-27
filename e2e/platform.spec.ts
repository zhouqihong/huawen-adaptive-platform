import { test, expect, type Page } from '@playwright/test';
import { statSync } from 'node:fs';

async function login(page: Page) {
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: '让既有教学资源，真正进入华校课堂。' })).toBeVisible();
  await page.getByLabel('工作邮箱').fill('admin@huawen.local');
  await page.getByLabel('密码').fill('Huawen2026!');
  await page.getByRole('button', { name: '进入学校工作区' }).click();
  await expect(page.getByRole('heading', { name: /学校管理员，欢迎回来/ })).toBeVisible();
}

test('桌面端完成场景配置、四智能体、教师终审与三类文件下载', async ({ page }) => {
  const scriptErrors: string[] = [];
  page.on('pageerror', (error) => scriptErrors.push(error.message));
  await login(page);
  await page.screenshot({ path: 'test-results/dashboard-desktop.png', fullPage: true });

  await page.getByRole('link', { name: '新建教学适配', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: '新建教学适配' })).toBeVisible();
  const title = `浏览器验收资源包 ${Date.now()}`;
  await page.locator('.field select').first().selectOption('class-demo');
  await page.locator('.field-full input').first().fill(title);
  await page.getByRole('button', { name: '下一步：选择授权资源' }).click();
  await expect(page.locator('.resource-option input:checked')).toHaveCount(3);
  await page.getByRole('button', { name: '下一步：配置八维场景' }).click();
  await expect(page.locator('.scene-field textarea')).toHaveCount(8);
  await page.getByRole('button', { name: '创建适配任务并进入运行页' }).click();

  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  await page.getByRole('button', { name: '运行全部步骤' }).click();
  await expect(page.getByRole('button', { name: '确认专业审核并发布正式版本' })).toBeVisible({ timeout: 45000 });
  await expect(page.getByText('任务步骤已执行，所有中间稿与版本均已保存。')).toBeVisible();
  await page.getByRole('button', { name: '质量与版本', exact: true }).click();
  await expect(page.getByText('未发现权利、隐私、题答或跨载体一致性阻断项。仍需教师进行专业终审。')).toBeVisible();
  await expect(page.locator('.timeline-item')).toHaveCount(5);
  await page.getByRole('button', { name: '课时与课件', exact: true }).click();
  await page.locator('.field-full textarea').first().fill('教师浏览器验收修改：依据本班学情调整活动支架，课堂使用前再次核对资源来源。');
  await page.getByRole('button', { name: '保存教师修改并校验' }).click();
  await expect(page.getByText('教师修改已保存，质量校验已重新执行。')).toBeVisible();
  await page.getByRole('button', { name: '确认专业审核并发布正式版本' }).click();
  await expect(page.getByText('教师终审通过，现已可以导出正式资源包。')).toBeVisible();

  const exports = [
    ['导出 DOCX 课时设计与题答', '.docx'],
    ['导出 PPTX 可编辑课件', '.pptx'],
    ['导出 PDF 打印版', '.pdf'],
  ] as const;
  for (const [button, extension] of exports) {
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: button, exact: true }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(new RegExp(`\\${extension}$`));
    const path = await download.path();
    expect(path).toBeTruthy();
    expect(statSync(path!).size).toBeGreaterThan(1000);
  }
  await page.screenshot({ path: 'test-results/adaptation-approved.png', fullPage: true });
  expect(scriptErrors).toEqual([]);
});

test('班级与成员表单在异步保存后正确重置并反馈', async ({ page }) => {
  await login(page);
  await page.goto('/classes');
  const className = `浏览器验收班 ${Date.now()}`;
  await page.locator('input[name="name"]').fill(className);
  await page.locator('input[name="country"]').fill('演示国别');
  await page.locator('input[name="homeLanguages"]').fill('意大利语,普通话');
  await page.locator('textarea[name="learnerProfile"]').fill('混合水平，需要分层任务。');
  await page.getByRole('button', { name: '保存班级', exact: true }).click();
  await expect(page.getByText('班级已建立，可在教学适配中使用。')).toBeVisible();
  await expect(page.locator('.notice-danger')).toHaveCount(0);
  await expect(page.locator('input[name="name"]')).toHaveValue('');
  await expect(page.getByText(className, { exact: true })).toBeVisible();

  await page.goto('/admin');
  const email = `qa-${Date.now()}@huawen.local`;
  await page.locator('form input[name="name"]').fill('验收教师');
  await page.locator('form input[name="email"]').fill(email);
  await page.locator('form input[name="password"]').fill('QaTeacher2026!');
  await page.getByRole('button', { name: '创建成员', exact: true }).click();
  await expect(page.getByText('新成员已加入当前学校工作区。')).toBeVisible();
  await expect(page.locator('.notice-danger')).toHaveCount(0);
  await expect(page.locator('form input[name="email"]')).toHaveValue('');
  await expect(page.getByText(email, { exact: true })).toBeVisible();
});

for (const width of [320, 375, 414, 768]) {
  test(`${width}px 移动端可登录、展开导航并访问资源中心`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await login(page);
    await page.getByRole('button', { name: '打开导航' }).click();
    await page.getByRole('link', { name: /资源中心/ }).click();
    await expect(page.getByRole('heading', { name: '授权资源中心' })).toBeVisible();
    await expect(page.getByText('节日主题课时设计（演示）').first()).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await page.screenshot({ path: `test-results/resources-mobile-${width}.png`, fullPage: true });
  });
}
