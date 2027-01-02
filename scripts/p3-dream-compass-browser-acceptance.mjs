import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const baseURL = process.env.BASE_URL || 'http://127.0.0.1:4173';
const artifactDir = path.resolve(process.env.P3_ARTIFACT_DIR || 'artifacts/p3-browser');
const commit = process.env.P3_TEST_COMMIT || 'unknown';
const githubEventSha = process.env.P3_GITHUB_EVENT_SHA || 'unknown';
const fixtureVersion = 'p3-dream-compass-fixture-v1';
const fixtureDescription = JSON.stringify({
  version: fixtureVersion,
  rootId: 'p3-e2e-root',
  title: 'P3隔离验收主线',
  branchName: 'P3浏览器验收分支',
  category: 'P3验收分类',
  tag: 'P3验收标签',
  returnSummary: 'P3浏览器验收：仅用于隔离测试的返回记录。',
});
const fixtureSha256 = createHash('sha256').update(fixtureDescription).digest('hex');

await mkdir(artifactDir, { recursive: true });
const playwrightRoot = process.env.PLAYWRIGHT_PACKAGE_ROOT || 'node_modules/playwright';
const { chromium } = await import(pathToFileURL(path.join(playwrightRoot, 'index.mjs')).href);

const evidence = {
  commit,
  githubEventSha,
  baseURL,
  fixtureVersion,
  fixtureSha256,
  startedAt: new Date().toISOString(),
  browser: {},
  steps: [],
  console: [],
  pageErrors: [],
  failedRequests: [],
  database: {},
};

function recordStep(name, detail = {}) {
  evidence.steps.push({ name, at: new Date().toISOString(), ...detail });
  console.log('[P3-E2E] ' + name + ' ' + JSON.stringify(detail));
}

async function capture(page, name) {
  await page.screenshot({
    path: path.join(artifactDir, name),
    fullPage: true,
    animations: 'disabled',
  });
}

async function clickVisible(locator, label) {
  const count = await locator.count();
  for (let i = 0; i < count; i += 1) {
    const candidate = locator.nth(i);
    if (await candidate.isVisible().catch(() => false)) {
      await candidate.click({ timeout: 12000 });
      return;
    }
  }
  throw new Error('找不到可见的 UI 控件：' + label + '（匹配数 ' + count + '）');
}

async function passFirstRunGate(page) {
  const continueButton = page.getByRole('button', { name: '同意并继续', exact: true });
  if (!(await continueButton.count())) return;
  const checkboxes = page.getByRole('checkbox');
  if (await checkboxes.count() !== 1) {
    throw new Error('首次使用确认页的复选框数量异常，拒绝猜测并继续。');
  }
  await checkboxes.check();
  await clickVisible(continueButton, '仅在临时自动化会话中通过首次使用确认');
  await page.waitForTimeout(700);
  recordStep('临时自动化会话已通过首次使用确认页', { isolatedSyntheticSession: true });
}

async function passUnofficialSourceGate(page) {
  const sourceWarning = page.getByText('无法确认当前使用的糯米机是否为官方版本。', { exact: true });
  if (!(await sourceWarning.count())) return;
  // The button appends its live countdown (e.g. "确定（10 秒）") to the accessible name.
  const confirmation = page.getByRole('button', { name: /^确定/ });
  if (!(await confirmation.count())) {
    throw new Error('检测到版本来源提醒正文，但没有找到对应的确定按钮。');
  }
  const deadline = Date.now() + 20000;
  while (!(await confirmation.first().isEnabled().catch(() => false))) {
    if (Date.now() > deadline) {
      throw new Error('非官方来源提醒的倒计时按钮在 20 秒内仍未启用。');
    }
    await page.waitForTimeout(250);
  }
  await clickVisible(confirmation, '确认隔离测试使用的源码版本提醒');
  await sourceWarning.waitFor({ state: 'hidden', timeout: 10000 });
  recordStep('已等待倒计时后通过临时测试会话的版本来源提醒');
}

async function passUsageLicenseGate(page) {
  const accept = page.getByRole('button', { name: '我已知悉，继续使用', exact: true });
  if (!(await accept.count())) return;
  await clickVisible(accept, '确认使用与授权说明（仅测试会话）');
  await page.getByText('使用与授权说明', { exact: true }).waitFor({
    state: 'hidden',
    timeout: 10000,
  });
  recordStep('已通过桌面启动后的使用与授权说明弹窗');
}


async function passFirstUseTutorial(page) {
  const skip = page.getByRole('button', { name: '直接跳过引导', exact: true });
  if (!(await skip.count())) return;
  await clickVisible(skip, '在隔离测试会话中跳过首次使用引导');
  await page.getByText(/为了您的使用体验/i).waitFor({ state: 'hidden', timeout: 10000 });
  recordStep('已通过真实 UI 跳过首次使用引导');
}


async function passSupportReceiptGate(page) {
  const receiptNotice = page.getByRole('dialog').filter({
    hasText: '11月打赏报告已出，快来看看吧！',
  });
  try {
    await receiptNotice.waitFor({ state: 'visible', timeout: 12000 });
    await clickVisible(
      receiptNotice.getByRole('button', { name: '关闭11月打赏报告已出，快来看看吧！', exact: true }),
      '关闭启动阶段的打赏报告说明（不触发打赏或感谢名单跳转）',
    );
    await receiptNotice.waitFor({ state: 'hidden', timeout: 10000 });
    recordStep('已通过真实 UI 关闭异步出现的打赏报告说明', { donationActionInvoked: false });
  } catch (error) {
    if (await receiptNotice.isVisible().catch(() => false)) throw error;
    recordStep('启动期间没有出现打赏报告公告');
  }

  // The update controller may advance to another November-style announcement
  // after the current one closes. Dismiss only each dialog's explicit close
  // control; never activate a visit, donation, opt-in, or settings action.
  for (let index = 0; index < 8; index += 1) {
    const dialog = page.locator('dialog.november-notice[open]').first();
    if (!(await dialog.isVisible().catch(() => false))) break;
    const close = dialog.locator('button[aria-label^="关闭"]').first();
    if (!(await close.count())) {
      throw new Error('发现启动公告，但没有明确的关闭按钮；拒绝触发其他公告操作。');
    }
    const dialogText = (await dialog.innerText().catch(() => '')).slice(0, 180);
    await clickVisible(close, '关闭排队的启动公告');
    await dialog.waitFor({ state: 'hidden', timeout: 10000 });
    recordStep('关闭一条排队的启动公告', { dialogText });
  }
}

/**
 * The simulation can relock the phone while asynchronous startup notices are
 * being checked. Treat a visible lock screen as a real UI state, tap the
 * original unlock surface, and wait for the launcher before opening an app.
 */
async function ensureLauncherUnlocked(page) {
  const dateApp = page.locator('[data-launcher-item="date"]');
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (await dateApp.isVisible().catch(() => false)) {
      recordStep('见面桌面图标已可见，无需额外解锁', { attempt });
      return;
    }

    const bodyText = await page.locator('body').innerText().catch(() => '');
    if (!bodyText.toLowerCase().includes('tap to unlock')) break;

    const lockScreenRoot = page.locator('div.cursor-pointer').filter({
      hasText: /tap to unlock/i,
    });
    if (!(await lockScreenRoot.count())) {
      throw new Error('检测到自动锁屏，但没有找到真实的解锁点击容器。');
    }
    await capture(page, `05-relock-before-launcher-${attempt + 1}.png`);
    await clickVisible(lockScreenRoot, '自动锁屏后重新点击真实解锁容器');
    await page.waitForFunction(
      () => !(document.body?.innerText || '').toLowerCase().includes('tap to unlock'),
      null,
      { timeout: 12000 },
    );
    await dateApp.waitFor({ state: 'visible', timeout: 12000 });
    recordStep('检测到启动公告处理期间自动锁屏，并通过真实 UI 重新解锁', { attempt: attempt + 1 });
  }

  if (!(await dateApp.isVisible().catch(() => false))) {
    const diagnostics = await page.evaluate(() => ({
      bodyText: (document.body?.innerText || '').slice(0, 2500),
      launcherItems: Array.from(document.querySelectorAll('[data-launcher-item]')).map(element => ({
        id: element.getAttribute('data-launcher-item'),
        visible: Boolean(element.getClientRects().length),
        text: (element.innerText || '').trim().slice(0, 120),
      })).slice(0, 40),
    }));
    recordStep('自动锁屏恢复后桌面仍未可见', diagnostics);
    throw new Error('启动公告处理结束后未能恢复到已解锁桌面。');
  }
}

async function clickAppEntry(page) {
  // The source acknowledgement dialog can appear after the home splash has
  // rendered. Dismiss that gate first; otherwise the splash button may be
  // detached while its overlay is mounted and Playwright clicks a stale node.
  await passUnofficialSourceGate(page);
  await page.waitForTimeout(700);

  const splashEntry = page.getByText('轻触进入', { exact: true });
  if (await splashEntry.count()) {
    try {
      await clickVisible(splashEntry, '从 SullyOS 启动画面继续启动');
    } catch (clickError) {
      // The source gate can mount in the same render cycle as the splash
      // click. If that detaches the splash node, acknowledge the real gate,
      // re-query the DOM, and only then retry the still-visible splash.
      await page.waitForTimeout(350);
      await passUnofficialSourceGate(page);
      await page.waitForTimeout(250);
      const refreshedSplash = page.getByText('轻触进入', { exact: true });
      if (!(await refreshedSplash.count())) {
        const launcherReady = await page.locator('[data-launcher-item="date"]').isVisible().catch(() => false);
        if (!launcherReady) throw clickError;
      } else {
        await clickVisible(refreshedSplash, '通过版本来源提醒后重新点击 SullyOS 启动画面');
      }
    }
    await page.waitForTimeout(700);
    // The version-source acknowledgement is intentionally shown after splash
    // entry in some first-run sequences; handle both timing variants.
    await passUnofficialSourceGate(page);
    await page.waitForTimeout(300);
    recordStep('已通过真实 UI 点击 SullyOS 启动画面并处理可能延迟出现的版本来源提醒');
  }

  const currentBodyText = await page.locator('body').innerText().catch(() => '');
  if (currentBodyText.toLowerCase().includes('tap to unlock')) {
    await capture(page, '03-lock-screen-before-unlock.png');
    const lockScreenRoot = page.locator('div.cursor-pointer').filter({
      hasText: /tap to unlock/i,
    });
    const matchingRoots = await lockScreenRoot.count();
    recordStep('检测到锁屏，定位其真实点击容器', { matchingRoots });
    if (matchingRoots === 0) {
      throw new Error('页面显示 Tap to Unlock，但没有找到源码定义的 cursor-pointer 锁屏点击容器。');
    }
    await clickVisible(lockScreenRoot, '点击真实锁屏容器触发 unlock()');
    await page.waitForFunction(
      () => !(document.body?.innerText || '').toLowerCase().includes('tap to unlock'),
      null,
      { timeout: 12000 },
    );
    await page.waitForTimeout(900);
    await capture(page, '04-launcher-home.png');
    recordStep('真实锁屏容器已触发解锁，Tap to Unlock 文案消失');
  }

  await passUsageLicenseGate(page);
  await passFirstUseTutorial(page);
  await passSupportReceiptGate(page);
  await page.waitForTimeout(300);
  await ensureLauncherUnlocked(page);

  const startupDiagnostics = await page.evaluate(() => ({
    bodyText: (document.body?.innerText || '').slice(0, 2500),
    dialogs: Array.from(document.querySelectorAll('dialog')).map(dialog => ({
      open: dialog.open,
      text: (dialog.innerText || '').slice(0, 700),
    })),
    launcherItems: Array.from(document.querySelectorAll('[data-launcher-item]')).map(element => ({
      id: element.getAttribute('data-launcher-item'),
      text: (element.innerText || '').trim().slice(0, 120),
      visible: Boolean(element.getClientRects().length),
    })).slice(0, 50),
    shellText: (document.querySelector('.sully-phone-shell')?.innerText || '').slice(0, 2500),
  }));
  recordStep('首次引导关闭后的桌面与启动弹窗状态', startupDiagnostics);
  await capture(page, '05-after-startup-guides.png');

  const dateApp = page.locator('[data-launcher-item="date"]');
  try {
    await dateApp.waitFor({ state: 'visible', timeout: 15000 });
  } catch {
    const finalDiagnostics = await page.evaluate(() => ({
      bodyText: (document.body?.innerText || '').slice(0, 3500),
      dialogs: Array.from(document.querySelectorAll('dialog')).map(dialog => ({
        open: dialog.open,
        text: (dialog.innerText || '').slice(0, 1000),
      })),
      launcherItems: Array.from(document.querySelectorAll('[data-launcher-item]')).map(element => ({
        id: element.getAttribute('data-launcher-item'),
        text: (element.innerText || '').trim().slice(0, 120),
        visible: Boolean(element.getClientRects().length),
      })).slice(0, 60),
    }));
    recordStep('桌面节点等待失败时的诊断信息', finalDiagnostics);
    await capture(page, '05-launcher-not-mounted.png');
    throw new Error('启动弹窗处理后，见面桌面图标仍未挂载或可见。');
  }
  await clickVisible(dateApp, '通过真实桌面图标打开见面应用');
  await page.getByRole('heading', { name: '选择见面对象' }).waitFor({
    state: 'visible',
    timeout: 20000,
  });
  recordStep('通过真实桌面图标成功打开见面应用');
}

async function openStorySurface(page) {
  await clickVisible(page.getByRole('button', { name: '剧情', exact: true }), '进入剧情');
  await page.getByRole('button', { name: '分支世界索引' }).waitFor({
    state: 'visible',
    timeout: 20000,
  });
}

async function openCompass(page) {
  await clickVisible(page.getByRole('button', { name: '分支世界索引' }), '打开造梦罗盘');
  await page.getByRole('heading', { name: '分支世界索引' }).waitFor({
    state: 'visible',
    timeout: 15000,
  });
}

async function readStoryTheaterPersistenceDiagnostics(page) {
  return page.evaluate(async () => {
    const { DB } = await import(new URL('/utils/db.ts', window.location.href).href);
    const appEntries = await DB.getStoryTheaters();
    const databases = await indexedDB.databases();
    const stores = [];
    for (const metadata of databases) {
      if (!metadata.name) continue;
      const request = indexedDB.open(metadata.name);
      const db = await new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error('IndexedDB diagnostic open failed'));
        request.onblocked = () => reject(new Error('IndexedDB diagnostic open was blocked'));
      });
      const objectStoreNames = Array.from(db.objectStoreNames);
      if (objectStoreNames.includes('story_theaters')) {
        const transaction = db.transaction('story_theaters', 'readonly');
        const read = transaction.objectStore('story_theaters').getAll();
        const entries = await new Promise((resolve, reject) => {
          read.onsuccess = () => resolve(read.result || []);
          read.onerror = () => reject(read.error || new Error('IndexedDB diagnostic read failed'));
        });
        stores.push({
          databaseName: metadata.name,
          databaseVersion: db.version,
          count: entries.length,
          ids: entries.map(entry => entry.id).sort(),
        });
      }
      db.close();
    }
    return {
      appDatabaseIds: appEntries.map(entry => entry.id).sort(),
      appDatabaseCount: appEntries.length,
      stores,
      pageStoryRows: Array.from(document.querySelectorAll('[data-testid="story-entry-row"]'))
        .map(row => row.getAttribute('data-story-entry-id')).filter(Boolean).sort(),
      visibleDialogs: Array.from(document.querySelectorAll('[role="dialog"]'))
        .filter(dialog => dialog.getClientRects().length > 0)
        .map(dialog => dialog.innerText.slice(0, 500)),
      visibleAlerts: Array.from(document.querySelectorAll('[role="alert"]'))
        .filter(alert => alert.getClientRects().length > 0)
        .map(alert => alert.innerText.slice(0, 500)),
      visibleToastText: (document.body?.innerText || '').split('\\n').filter(line =>
        /删除|失败|保留|剧情记录/.test(line),
      ).slice(-12),
    };
  });
}

async function readFixtureDatabase(page) {
  return page.evaluate(async () => {
    const databases = await indexedDB.databases();
    for (const metadata of databases) {
      if (!metadata.name) continue;
      const openRequest = indexedDB.open(metadata.name);
      const db = await new Promise((resolve, reject) => {
        openRequest.onsuccess = () => resolve(openRequest.result);
        openRequest.onerror = () => reject(openRequest.error || new Error('IndexedDB open failed'));
        openRequest.onblocked = () => reject(new Error('IndexedDB read-only inspection was blocked'));
      });
      if (!db.objectStoreNames.contains('story_theaters')) {
        db.close();
        continue;
      }
      const transaction = db.transaction('story_theaters', 'readonly');
      const request = transaction.objectStore('story_theaters').getAll();
      const records = await new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error('IndexedDB getAll failed'));
        transaction.onabort = () => reject(transaction.error || new Error('IndexedDB read transaction aborted'));
      });
      db.close();
      return records.map(entry => ({
        id: entry.id,
        title: entry.title,
        rootId: entry.branch?.rootId || null,
        parentId: entry.branch?.parentId || null,
        branchName: entry.branch?.name || null,
        worldName: entry.branch?.world?.worldName || null,
        worldStatus: entry.branch?.world?.status || null,
        categoryId: entry.branch?.world?.categoryId || null,
        kind: entry.branch?.world?.kind || null,
        tagIds: entry.branch?.world?.tagIds || [],
        rootCategoryLabels: entry.branchWorldTriggerConfig?.categories || [],
        rootTagLabels: entry.branchWorldTriggerConfig?.tags || [],
        returnNotes: (entry.branchWorldReturnNotes || []).map(note => ({
          sourceBranchId: note.sourceBranchId,
          summary: note.summary,
        })),
        carryoverRecords: entry.branchWorldCarryoverRecords || [],
        characterIds: entry.characterIds || [],
        isBranch: Boolean(entry.branch),
      }));
    }
    throw new Error('Could not find the isolated SullyOS IndexedDB database containing story_theaters.');
  });
}

let browser;
let context;
let page;
try {
  browser = await chromium.launch({ headless: true });
  context = await browser.newContext({
    viewport: { width: 430, height: 932 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    locale: 'zh-CN',
    timezoneId: 'America/Los_Angeles',
  });
  await context.tracing.start({ screenshots: true, snapshots: true, sources: true });
  page = await context.newPage();

  page.on('console', message => {
    if (message.type() === 'error' || message.type() === 'warning') {
      evidence.console.push({
        type: message.type(),
        text: message.text().slice(0, 1200),
      });
    }
  });
  page.on('pageerror', error => {
    evidence.pageErrors.push(String(error.stack || error).slice(0, 2000));
  });
  page.on('requestfailed', request => {
    evidence.failedRequests.push({
      url: request.url().slice(0, 400),
      method: request.method(),
      error: request.failure()?.errorText || 'unknown',
    });
  });

  evidence.browser.version = browser.version();
  await page.goto(baseURL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.locator('body').waitFor({ state: 'visible', timeout: 30000 });
  await page.waitForTimeout(2500);
  await passFirstRunGate(page);
  evidence.browser.userAgent = await page.evaluate(() => navigator.userAgent);
  evidence.browser.indexedDBDatabasesBeforeFixture = await page.evaluate(async () => (await indexedDB.databases()).map(db => ({ name: db.name, version: db.version })));
  await capture(page, '01-home.png');
  recordStep('完整 SullyOS 应用已打开', {
    url: page.url(),
    title: await page.title(),
    chromium: evidence.browser.version,
  });

  const seeded = await page.evaluate(async () => {
    const { DB } = await import(new URL('/utils/db.ts', window.location.href).href);
    const { createStoryTheaterDraft, storyTheaterThreadId } = await import(new URL('/utils/storyTheater.ts', window.location.href).href);
    const { createDefaultBranchWorldTriggerConfig } = await import(new URL('/utils/storyBranchWorld.ts', window.location.href).href);
    const characters = await DB.getAllCharacters();
    if (!characters.length) throw new Error('隔离测试会话中没有可用的默认测试角色，拒绝使用用户数据替代 fixture。');
    const before = await DB.getStoryTheaters();
    if (before.length !== 0) {
      throw new Error('隔离浏览器的剧情数据库不是空的，拒绝写入 fixture；已有 ' + before.length + ' 条记录。');
    }
    const root = createStoryTheaterDraft();
    Object.assign(root, {
      id: 'p3-e2e-root',
      title: 'P3隔离验收主线',
      premise: '仅用于 GitHub Actions 独立 Chromium profile 的自动化验收。',
      writesToCharacterMemory: false,
      characterIds: [characters[0].id],
      branchWorldTriggerConfig: createDefaultBranchWorldTriggerConfig(),
    });
    await DB.saveStoryTheater(root);
    const sourceMessageId = await DB.saveMessage({
      charId: storyTheaterThreadId(root.id),
      role: 'assistant',
      type: 'text',
      content: 'P3合成来源原文：仅用于隔离浏览器验收。',
      metadata: { source: 'story_theater', theaterId: root.id },
    });
    const after = await DB.getStoryTheaters();
    if (after.length !== 1 || after[0].id !== 'p3-e2e-root') {
      throw new Error('隔离 fixture 写入后数据库快照不符合预期。');
    }
    return { beforeCount: before.length, afterCount: after.length, rootId: root.id, sourceMessageId, characterId: characters[0].id };
  });
  recordStep('已验证空 IndexedDB 并写入唯一隔离主线 fixture', seeded);
  evidence.database.before = { storyTheaters: seeded.beforeCount };
  evidence.database.afterSeed = {
    storyTheaters: seeded.afterCount,
    rootId: seeded.rootId,
    sourceMessageId: seeded.sourceMessageId,
    characterId: seeded.characterId,
  };
  evidence.browser.indexedDBDatabasesAfterFixture = await page.evaluate(async () => (await indexedDB.databases()).map(db => ({ name: db.name, version: db.version })));

  await clickAppEntry(page);
  await page.getByRole('heading', { name: '选择见面对象' }).waitFor({
    state: 'visible',
    timeout: 20000,
  });
  await capture(page, '02-date-app.png');
  recordStep('通过首页真实入口打开见面应用');

  await openStorySurface(page);
  await capture(page, '03-story-mainline.png');
  recordStep('从见面应用进入剧情主线列表');

  await clickVisible(
    page.getByRole('button').filter({ hasText: 'P3隔离验收主线' }).first(),
    '打开合成主线会话',
  );
  await page.getByTestId('story-time-status').waitFor({ state: 'visible', timeout: 12000 });
  await capture(page, '03-story-mainline-session-time-status.png');
  recordStep('进入真实主线会话');

  const timeStatus = page.getByTestId('story-time-status');
  const timeStatusText = await timeStatus.innerText();
  assert.match(timeStatusText, /世界：主线/);
  assert.match(timeStatusText, /现实记录时间：/);
  assert.doesNotMatch(timeStatusText, /现实记录时间：暂无记录/);
  assert.match(timeStatusText, /剧情时间：未标注/);
  recordStep('真实剧情会话状态栏分别显示主线、现实消息记录时间与独立剧情时间字段', { status: timeStatusText });

  await clickVisible(page.locator('header.meeting-story-header button').first(), '从主线会话返回剧情列表');
  await page.getByRole('button', { name: '分支世界索引' }).waitFor({ state: 'visible', timeout: 12000 });
  await openCompass(page);
  await capture(page, '04-dream-compass-index.png');
  assert.ok(await page.getByText('P3隔离验收主线', { exact: true }).count() >= 1);

  const emptyState = await page.getByText('还没有分支世界档案', { exact: true }).count();
  assert.ok(emptyState >= 1, '新 fixture 的造梦罗盘应显示空分支状态');
  recordStep('造梦罗盘空状态显示正常');

  const categoryInput = page.getByPlaceholder('新分类名称');
  await categoryInput.fill('P3验收分类');
  await clickVisible(categoryInput.locator('xpath=..').getByRole('button'), '添加世界主分类');

  const tagInput = page.getByPlaceholder('新标签名称');
  await tagInput.fill('P3验收标签');
  await clickVisible(tagInput.locator('xpath=..').getByRole('button'), '添加世界标签');
  await page.getByRole('checkbox', { name: '允许在分支世界里继续开启嵌套世界' }).check();

  await clickVisible(page.getByRole('button', { name: '保存主线设置' }), '保存主线分类、标签与嵌套权限');
  await page.waitForTimeout(700);

  const rootAfterCatalog = await page.evaluate(async () => {
    const { DB } = await import(new URL('/utils/db.ts', window.location.href).href);
    const root = (await DB.getStoryTheaters()).find(entry => entry.id === 'p3-e2e-root');
    return root?.branchWorldTriggerConfig || null;
  });
  assert.ok(rootAfterCatalog?.categories?.some(item => item.label === 'P3验收分类'));
  assert.ok(rootAfterCatalog?.tags?.some(item => item.label === 'P3验收标签'));
  assert.equal(rootAfterCatalog?.allowNestedWorlds, true, '主线嵌套世界权限没有持久化');
  recordStep('自定义主分类、多标签目录与允许嵌套世界的权限已保存到 IndexedDB');

  await clickVisible(page.getByRole('button', { name: '新建世界' }), '新建分支世界');
  await page.getByRole('heading', { name: '造梦罗盘' }).waitFor({
    state: 'visible',
    timeout: 12000,
  });
  await clickVisible(page.getByRole('button', { name: '取消，留在主线' }), '取消分支创建');
  assert.equal((await readFixtureDatabase(page)).length, 1);
  recordStep('取消分支创建不产生数据库记录');

  await clickVisible(page.getByRole('button', { name: '新建世界' }), '重新打开新建世界');
  await page.getByRole('heading', { name: '造梦罗盘' }).waitFor({
    state: 'visible',
    timeout: 12000,
  });

  const creatorSelect = page.locator('label').filter({ hasText: '造世主导者' }).locator('select');
  await creatorSelect.selectOption('user');

  const worldNameAuthorSelect = page.locator('label').filter({ hasText: '世界名称由谁决定？' }).locator('select');
  await worldNameAuthorSelect.selectOption('user');
  await page.getByPlaceholder('例如：白塔与恶魔').fill('P3浏览器验收分支');

  await page.locator('label').filter({ hasText: '身份由谁设定？' }).locator('select').first().selectOption('preserve');
  await capture(page, '05-compass-create-world.png');

  await clickVisible(page.getByRole('button', { name: '创建并进入分支世界' }), '创建并进入分支世界');
  await page.getByRole('button', { name: '结束分支并返回主线' }).waitFor({
    state: 'visible',
    timeout: 30000,
  });
  await capture(page, '06-branch-session.png');

  let dbSnapshot = await readFixtureDatabase(page);
  const branchEntry = dbSnapshot.find(entry => entry.isBranch);
  assert.ok(branchEntry, '创建分支后 IndexedDB 中没有分支记录');
  assert.equal(branchEntry.rootId, 'p3-e2e-root');
  assert.equal(branchEntry.worldName, 'P3浏览器验收分支');
  assert.equal(branchEntry.worldStatus, 'active');
  assert.equal(dbSnapshot.length, 2);
  const branchMessages = await page.evaluate(async (branchId) => {
    const { DB } = await import(new URL('/utils/db.ts', window.location.href).href);
    const { storyTheaterThreadId } = await import(new URL('/utils/storyTheater.ts', window.location.href).href);
    return DB.getMessagesByCharId(storyTheaterThreadId(branchId), true);
  }, branchEntry.id);
  const branchSourceMessage = branchMessages.find(message => message.content.includes('P3合成来源原文'));
  assert.ok(branchSourceMessage, '分支没有继承用于结构化带回的隔离来源原文');
  evidence.database.branchSourceMessageId = branchSourceMessage.id;
  evidence.database.afterBranchCreate = dbSnapshot;
  recordStep('通过真实 UI 创建分支；IndexedDB 只包含目标主线和新分支', {
    branchId: branchEntry.id,
    databaseEntries: dbSnapshot.length,
  });

  // Exercise nested creation through the actual session trigger and CompassWizard.
  // The parent is the active branch session; no direct IndexedDB fixture writes are used.
  await page.locator('textarea.meeting-story-input').fill('打开造梦罗盘');
  await clickVisible(page.locator('button.story-send-button'), '从一级分支会话触发嵌套造梦罗盘');
  await page.getByRole('heading', { name: '造梦罗盘' }).waitFor({ state: 'visible', timeout: 12000 });
  await page.locator('label').filter({ hasText: '造世主导者' }).locator('select').selectOption('user');
  await page.locator('label').filter({ hasText: '世界名称由谁决定？' }).locator('select').selectOption('user');
  await page.getByPlaceholder('例如：白塔与恶魔').fill('P3真实二级嵌套世界');
  await page.locator('label').filter({ hasText: '身份由谁设定？' }).locator('select').first().selectOption('preserve');
  await capture(page, '06-nested-world-wizard.png');
  await clickVisible(page.getByRole('button', { name: '创建并进入分支世界' }), '通过真实造梦罗盘创建二级嵌套世界');
  await page.getByRole('button', { name: '结束分支并返回主线' }).waitFor({ state: 'visible', timeout: 30000 });
  let uiCreatedSnapshot = await readFixtureDatabase(page);
  const nestedEntry = uiCreatedSnapshot.find(entry => entry.parentId === branchEntry.id);
  assert.ok(nestedEntry, '真实 UI 创建的二级世界没有写入父级分支 ID');
  assert.equal(nestedEntry.rootId, 'p3-e2e-root');
  assert.equal(nestedEntry.worldName, 'P3真实二级嵌套世界');
  assert.equal(uiCreatedSnapshot.length, 3);
  recordStep('通过一级分支会话中的真实触发词与造梦罗盘创建二级世界', {
    nestedId: nestedEntry.id, parentId: nestedEntry.parentId, rootId: nestedEntry.rootId,
  });

  await page.locator('textarea.meeting-story-input').fill('打开造梦罗盘');
  await clickVisible(page.locator('button.story-send-button'), '从二级分支会话触发三级造梦罗盘');
  await page.getByRole('heading', { name: '造梦罗盘' }).waitFor({ state: 'visible', timeout: 12000 });
  await page.locator('label').filter({ hasText: '造世主导者' }).locator('select').selectOption('user');
  await page.locator('label').filter({ hasText: '世界名称由谁决定？' }).locator('select').selectOption('user');
  await page.getByPlaceholder('例如：白塔与恶魔').fill('P3真实三级嵌套世界');
  await page.locator('label').filter({ hasText: '身份由谁设定？' }).locator('select').first().selectOption('preserve');
  await clickVisible(page.getByRole('button', { name: '创建并进入分支世界' }), '通过真实造梦罗盘创建三级嵌套世界');
  await page.getByRole('button', { name: '结束分支并返回主线' }).waitFor({ state: 'visible', timeout: 30000 });
  uiCreatedSnapshot = await readFixtureDatabase(page);
  const thirdLevelEntry = uiCreatedSnapshot.find(entry => entry.parentId === nestedEntry.id);
  assert.ok(thirdLevelEntry, '真实 UI 创建的三级世界没有写入二级父级 ID');
  assert.equal(thirdLevelEntry.rootId, 'p3-e2e-root');
  assert.equal(thirdLevelEntry.worldName, 'P3真实三级嵌套世界');
  assert.equal(uiCreatedSnapshot.length, 4);
  recordStep('通过二级分支会话中的真实触发词与造梦罗盘创建三级世界', {
    thirdLevelId: thirdLevelEntry.id, parentId: thirdLevelEntry.parentId, rootId: thirdLevelEntry.rootId,
  });

  // Re-open the world index and prove the actual UI-created descendants render
  // at their persisted ancestry depth, then return to the first-level branch.
  await clickVisible(page.locator('header.meeting-story-header button').first(), '从三级分支会话返回剧情列表');
  await page.getByRole('button', { name: '分支世界索引' }).waitFor({ state: 'visible', timeout: 12000 });
  await openCompass(page);
  const uiNestedRow = page.locator('[data-testid="branch-world-row"][data-branch-depth="2"]').filter({ hasText: 'P3真实二级嵌套世界' });
  await uiNestedRow.waitFor({ state: 'visible', timeout: 12000 });
  assert.equal(await uiNestedRow.evaluate(element => getComputedStyle(element).marginLeft), '28px');
  const uiThirdLevelRow = page.locator('[data-testid="branch-world-row"][data-branch-depth="3"]').filter({ hasText: 'P3真实三级嵌套世界' });
  await uiThirdLevelRow.waitFor({ state: 'visible', timeout: 12000 });
  assert.equal(await uiThirdLevelRow.evaluate(element => getComputedStyle(element).marginLeft), '42px');
  await clickVisible(page.locator('[data-testid="branch-world-row"]').filter({ hasText: 'P3浏览器验收分支' }).getByRole('button').first(), '重新打开一级父分支继续验收');
  await page.getByRole('button', { name: '结束分支并返回主线' }).waitFor({ state: 'visible', timeout: 12000 });
  recordStep('真实 UI 创建的二级、三级世界分别按 28px、42px 缩进；成功重新进入一级父分支');

  const timelineButton = page.getByRole('navigation', { name: '剧情分支' }).getByRole('button');
  await clickVisible(timelineButton, '打开分支时间轴');
  await page.getByRole('heading', { name: '分支时间轴' }).waitFor({
    state: 'visible',
    timeout: 12000,
  });
  await capture(page, '07-branch-timeline.png');

  await clickVisible(page.getByRole('button', { name: '返回剧情' }), '从时间轴返回剧情');
  await page.getByRole('button', { name: '结束分支并返回主线' }).waitFor({ state: 'visible' });
  recordStep('打开并退出真实分支时间轴');

  await clickVisible(page.getByRole('button', { name: '结束分支并返回主线' }), '打开返回主线审核');
  const returnInput = page.getByPlaceholder('填写你明确希望主线保留的内容；留空表示不添加文字说明。');
  await returnInput.fill('P3浏览器验收：仅用于隔离测试的结构化返回记录。');
  const structuredToggle = page.getByRole('checkbox', { name: /启用逐条结构化记忆带回/ });
  await structuredToggle.check();
  await page.locator('label').filter({ hasText: '内容类别' }).locator('select').selectOption('experience');
  await page.locator('label').filter({ hasText: '由哪位角色持有' }).locator('select').selectOption(branchEntry.characterIds[0]);
  await page.locator('label').filter({ hasText: '带回时机' }).locator('select').selectOption('on_return');
  const sourceRow = page.locator('label').filter({ hasText: 'P3合成来源原文' }).last();
  // Click the visible label text rather than the checkbox's left edge: the
  // app's floating quick-action handle can overlap that edge on narrow screens.
  await sourceRow.click({ position: { x: 220, y: 18 } });
  assert.equal(await sourceRow.locator('input[type="checkbox"]').isChecked(), true, '来源原文复选框没有通过真实标签点击选中');
  await capture(page, '08-return-review-structured-carryover.png');

  await clickVisible(page.getByRole('button', { name: '结束并返回主线' }), '确认返回主线');
  await clickVisible(page.locator('header.meeting-story-header button').first(), '从主线会话返回剧情列表');
  await page.getByRole('button', { name: '分支世界索引' }).waitFor({
    state: 'visible',
    timeout: 20000,
  });
  await page.waitForTimeout(700);

  dbSnapshot = await readFixtureDatabase(page);
  const rootAfterReturn = dbSnapshot.find(entry => entry.id === 'p3-e2e-root');
  const branchAfterReturn = dbSnapshot.find(entry => entry.id === branchEntry.id);
  assert.equal(branchAfterReturn?.worldStatus, 'returned');
  assert.ok(rootAfterReturn?.returnNotes?.some(note =>
    note.sourceBranchId === branchAfterReturn.id &&
    note.summary === 'P3浏览器验收：仅用于隔离测试的结构化返回记录。'
  ));
  const approvedCarryover = rootAfterReturn?.carryoverRecords?.find(item => item.sourceBranchId === branchAfterReturn.id);
  assert.ok(approvedCarryover, '用户已在真实 UI 勾选批准，但主线没有结构化带回记录');
  assert.equal(approvedCarryover.decision, 'applied');
  assert.equal(approvedCarryover.timing, 'on_return');
  assert.equal(approvedCarryover.holderPersonId, branchEntry.characterIds[0]);
  assert.deepEqual(approvedCarryover.sourceMessageIds, [branchSourceMessage.id]);
  assert.match(approvedCarryover.sourceRevision, /^[0-9a-f]{64}$/);
  evidence.database.afterReturn = dbSnapshot;
  recordStep('真实 UI 明确批准结构化带回；来源、持有角色、指纹和 applied 状态均已持久化');
  await capture(page, '09-returned-to-mainline.png');

  await openCompass(page);
  const targetBranchRow = page.locator('[data-testid="branch-world-row"]').filter({
    hasText: 'P3浏览器验收分支',
  });
  await targetBranchRow.waitFor({ state: 'visible', timeout: 12000 });
  const categorySelect = targetBranchRow.locator('select[aria-label^="分类分支"]');
  assert.equal(await categorySelect.count(), 1, '目标一级分支应只有一个分类选择器');
  await categorySelect.selectOption({ label: 'P3验收分类' });

  await clickVisible(targetBranchRow.locator('details').locator('summary'), '展开目标一级分支的世界标签管理');
  const assignedTagCheckbox = targetBranchRow.getByRole('checkbox', { name: 'P3验收标签', exact: true });
  await assignedTagCheckbox.click();
  await page.waitForFunction((label) => {
    return Array.from(document.querySelectorAll('input[type="checkbox"]')).some(input =>
      input.checked && input.closest('label')?.innerText.includes(label),
    );
  }, 'P3验收标签', { timeout: 15000 });
  await page.waitForTimeout(300);

  const search = page.getByPlaceholder('搜索世界、身份、状态标签…');
  await search.fill('P3浏览器验收分支');
  await page.getByText('P3浏览器验收分支', { exact: false }).first().waitFor({
    state: 'visible',
    timeout: 12000,
  });
  await capture(page, '10-category-tags-search.png');

  dbSnapshot = await readFixtureDatabase(page);
  const finalBranch = dbSnapshot.find(entry => entry.id === branchEntry.id);
  const finalRoot = dbSnapshot.find(entry => entry.id === 'p3-e2e-root');
  const expectedCategory = finalRoot?.rootCategoryLabels?.find(item => item.label === 'P3验收分类');
  const expectedTag = finalRoot?.rootTagLabels?.find(item => item.label === 'P3验收标签');
  assert.ok(expectedCategory && expectedTag, '主线分类/标签目录缺失');
  assert.equal(finalBranch?.categoryId, expectedCategory.id, '分支主分类未持久化');
  assert.ok(finalBranch?.tagIds?.includes(expectedTag.id), '分支标签未持久化');
  assert.equal(finalBranch?.kind, 'compass', '用户分类不应覆盖内部世界行为 kind');
  assert.equal(finalBranch?.worldStatus, 'returned');
  evidence.database.afterCategoryTagSearch = dbSnapshot;
  recordStep('主分类、标签和关键词搜索均已核对持久化', {
    categoryId: finalBranch.categoryId,
    kind: finalBranch.kind,
    tagIds: finalBranch.tagIds,
  });

  // A second branch exercises explicit opt-out: returning without enabling the
  // structured-carryover checkbox must preserve the branch but add no root record.
  await clickVisible(page.getByRole('button', { name: '新建世界' }), '创建用于验证拒绝带回的第二个分支');
  await page.getByRole('heading', { name: '造梦罗盘' }).waitFor({ state: 'visible', timeout: 12000 });
  const secondCreator = page.locator('label').filter({ hasText: '造世主导者' }).locator('select');
  await secondCreator.selectOption('user');
  const secondNameAuthor = page.locator('label').filter({ hasText: '世界名称由谁决定？' }).locator('select');
  await secondNameAuthor.selectOption('user');
  await page.getByPlaceholder('例如：白塔与恶魔').fill('P3拒绝带回分支');
  await page.locator('label').filter({ hasText: '身份由谁设定？' }).locator('select').first().selectOption('preserve');
  await clickVisible(page.getByRole('button', { name: '创建并进入分支世界' }), '创建拒绝带回测试分支');
  await page.getByRole('button', { name: '结束分支并返回主线' }).waitFor({ state: 'visible', timeout: 30000 });
  const optOutBranch = await readFixtureDatabase(page).then(rows => rows.find(item => item.isBranch && item.worldName === 'P3拒绝带回分支'));
  assert.ok(optOutBranch, '第二个隔离分支未创建');
  const secondBranchEntry = optOutBranch;
  await clickVisible(page.getByRole('button', { name: '结束分支并返回主线' }), '打开拒绝带回审核');
  const optOutToggle = page.getByRole('checkbox', { name: /启用逐条结构化记忆带回/ });
  assert.equal(await optOutToggle.isChecked(), false, '结构化带回默认必须保持关闭');
  await clickVisible(page.getByRole('button', { name: '继续留在世界中' }), '取消一次返回审核');
  assert.equal((await readFixtureDatabase(page)).find(item => item.id === optOutBranch.id)?.worldStatus, 'active');
  await clickVisible(page.getByRole('button', { name: '结束分支并返回主线' }), '重新打开拒绝带回审核');
  await clickVisible(page.getByRole('button', { name: '结束并返回主线' }), '明确拒绝结构化记忆带回并返回主线');
  await clickVisible(page.locator('header.meeting-story-header button').first(), '从拒绝带回分支返回剧情列表');
  await page.getByRole('button', { name: '分支世界索引' }).waitFor({ state: 'visible', timeout: 20000 });
  await openCompass(page);
  const afterOptOut = await readFixtureDatabase(page);
  const rootAfterOptOut = afterOptOut.find(item => item.id === 'p3-e2e-root');
  const returnedOptOutBranch = afterOptOut.find(item => item.id === optOutBranch.id);
  assert.equal(returnedOptOutBranch?.worldStatus, 'returned');
  assert.equal(rootAfterOptOut?.carryoverRecords?.length, 1, '拒绝带回不得新增结构化记录');
  assert.ok(!rootAfterOptOut?.carryoverRecords?.some(item => item.sourceBranchId === optOutBranch.id));
  evidence.database.afterOptOut = afterOptOut;
  recordStep('真实 UI 保持结构化带回关闭并返回；数据库没有为拒绝分支写入任何带回记录');

  // Add a synthetic nested descendant to the isolated fixture and verify the
  // real Compass index renders its parent depth instead of flattening the tree.
  const nestedSeed = await page.evaluate(async (parentId) => {
    const { DB } = await import(new URL('/utils/db.ts', window.location.href).href);
    const records = await DB.getStoryTheaters();
    const parent = records.find(entry => entry.id === parentId);
    const root = records.find(entry => entry.id === 'p3-e2e-root');
    if (!parent?.branch?.world || !root?.branchWorldTriggerConfig) {
      throw new Error('无法为嵌套世界 UI fixture 找到父分支或主线目录。');
    }
    const category = root.branchWorldTriggerConfig.categories?.find(item => item.label === 'P3验收分类');
    if (!category) throw new Error('嵌套世界 fixture 缺少已持久化的验收分类。');
    const now = Date.now();
    const nested = {
      ...parent,
      id: 'p3-e2e-nested',
      createdAt: now,
      updatedAt: now,
      branch: {
        ...parent.branch,
        rootId: 'p3-e2e-root',
        parentId: parent.id,
        name: 'P3嵌套世界分支',
        world: {
          ...parent.branch.world,
          worldName: 'P3嵌套世界',
          categoryId: category.id,
          status: 'active',
        },
      },
    };
    await DB.saveStoryTheater(nested);
    return {
      id: nested.id,
      parentId: nested.branch.parentId,
      rootId: nested.branch.rootId,
      categoryId: nested.branch.world.categoryId,
    };
  }, branchEntry.id);
  assert.equal(nestedSeed.parentId, branchEntry.id);
  assert.equal(nestedSeed.rootId, 'p3-e2e-root');
  const nestedStored = (await readFixtureDatabase(page)).find(item => item.id === 'p3-e2e-nested');
  assert.equal(nestedStored?.parentId, branchEntry.id, '嵌套世界 fixture 未持久化正确的父级 ID');
  assert.equal(nestedStored?.categoryId, nestedSeed.categoryId, '嵌套世界 fixture 未归入当前可见分类');
  const thirdLevelSeed = await page.evaluate(async (parentId) => {
    const { DB } = await import(new URL('/utils/db.ts', window.location.href).href);
    const records = await DB.getStoryTheaters();
    const parent = records.find(entry => entry.id === parentId);
    if (!parent?.branch?.world) throw new Error('无法为三级嵌套 fixture 找到二级父分支。');
    const now = Date.now();
    const nested = {
      ...parent,
      id: 'p3-e2e-nested-third',
      createdAt: now,
      updatedAt: now,
      branch: {
        ...parent.branch,
        rootId: 'p3-e2e-root',
        parentId: parent.id,
        name: 'P3三级嵌套世界分支',
        world: { ...parent.branch.world, worldName: 'P3三级嵌套世界', status: 'active' },
      },
    };
    await DB.saveStoryTheater(nested);
    return { id: nested.id, parentId: nested.branch.parentId, rootId: nested.branch.rootId };
  }, nestedSeed.id);
  assert.equal(thirdLevelSeed.parentId, nestedSeed.id);
  assert.equal(thirdLevelSeed.rootId, 'p3-e2e-root');
  // This is a direct synthetic IndexedDB fixture, not a UI-created branch.
  // Reload the application so its owning story-list state re-reads the database;
  // merely closing and reopening the panel would reuse the parent's stale snapshot.
  // Re-open the same origin in a fresh page within the same isolated browser
  // context. This mounts a new application runtime while preserving the exact
  // IndexedDB/localStorage profile, avoiding reuse of the prior React tree.
  const priorPage = page;
  const nestedIndexPage = await context.newPage();
  nestedIndexPage.on('console', message => {
    if (message.type() === 'error' || message.type() === 'warning') {
      evidence.console.push({
        type: message.type(),
        text: message.text().slice(0, 1200),
      });
    }
  });
  nestedIndexPage.on('pageerror', error => {
    evidence.pageErrors.push(String(error.stack || error).slice(0, 2000));
  });
  nestedIndexPage.on('requestfailed', request => {
    evidence.failedRequests.push({
      url: request.url().slice(0, 400),
      method: request.method(),
      error: request.failure()?.errorText || 'unknown',
    });
  });
  await nestedIndexPage.goto(baseURL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await nestedIndexPage.locator('body').waitFor({ state: 'visible', timeout: 30000 });
  await nestedIndexPage.waitForFunction(
    () => Boolean((document.body?.innerText || '').trim()),
    null,
    { timeout: 30000 },
  );
  const remountDiagnostics = await nestedIndexPage.evaluate(() => ({
    bodyText: (document.body?.innerText || '').slice(0, 1200),
    origin: window.location.origin,
    indexedDBAvailable: typeof indexedDB !== 'undefined',
  }));
  recordStep('在同一隔离浏览器上下文的新页面重新挂载 SullyOS', remountDiagnostics);
  if (remountDiagnostics.origin !== new URL(baseURL).origin || !remountDiagnostics.indexedDBAvailable) {
    throw new Error('新页面没有恢复到原隔离存储来源，拒绝继续嵌套世界验收。');
  }
  await priorPage.close();
  page = nestedIndexPage;
  await clickAppEntry(page);
  await page.getByRole('heading', { name: '选择见面对象' }).waitFor({ state: 'visible', timeout: 20000 });
  await openStorySurface(page);
  await openCompass(page);
  await page.waitForTimeout(500);
  const nestedRow = page.locator('[data-testid="branch-world-row"][data-branch-depth="2"]')
    .filter({ hasText: 'P3嵌套世界' });
  await nestedRow.waitFor({ state: 'visible', timeout: 12000 });
  const nestedMargin = await nestedRow.evaluate(element => getComputedStyle(element).marginLeft);
  assert.equal(nestedMargin, '28px', '二级嵌套世界应相对父级缩进两个层级');
  const thirdLevelRow = page.locator('[data-testid="branch-world-row"][data-branch-depth="3"]')
    .filter({ hasText: 'P3三级嵌套世界' });
  await thirdLevelRow.waitFor({ state: 'visible', timeout: 12000 });
  const thirdLevelMargin = await thirdLevelRow.evaluate(element => getComputedStyle(element).marginLeft);
  assert.equal(thirdLevelMargin, '42px', '三级嵌套世界应相对父级缩进三个层级');
  const nestedSnapshot = await readFixtureDatabase(page);
  assert.equal(nestedSnapshot.find(item => item.id === 'p3-e2e-nested')?.parentId, branchEntry.id);
  assert.equal(nestedSnapshot.find(item => item.id === 'p3-e2e-nested-third')?.parentId, nestedSeed.id);
  evidence.database.afterNestedWorld = nestedSnapshot;
  recordStep('真实 Dream Compass UI 将二级与三级嵌套世界按父子关系分别缩进 28px、42px 显示', {
    nestedId: nestedSeed.id,
    parentId: nestedSeed.parentId,
    marginLeft: nestedMargin,
    thirdLevelId: thirdLevelSeed.id,
    thirdLevelParentId: thirdLevelSeed.parentId,
    thirdLevelMarginLeft: thirdLevelMargin,
  });
  await capture(page, '11-nested-world-tree.png');

  // Verify persistence from a fresh tab in the same isolated browser context.
  // This avoids depending on the app's current in-app navigation state while
  // retaining the same origin-scoped IndexedDB profile.
  const persistencePage = await context.newPage();
  persistencePage.on('console', message => {
    if (message.type() === 'error' || message.type() === 'warning') {
      evidence.console.push({
        type: message.type(),
        text: message.text().slice(0, 1200),
      });
    }
  });
  persistencePage.on('pageerror', error => {
    evidence.pageErrors.push(String(error.stack || error).slice(0, 2000));
  });
  persistencePage.on('requestfailed', request => {
    evidence.failedRequests.push({
      url: request.url().slice(0, 400),
      method: request.method(),
      error: request.failure()?.errorText || 'unknown',
    });
  });
  await persistencePage.goto(baseURL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await persistencePage.locator('body').waitFor({ state: 'visible', timeout: 30000 });
  await persistencePage.waitForTimeout(1500);
  page = persistencePage;
  const persistenceOrigin = await page.evaluate(() => ({
    href: window.location.href,
    origin: window.location.origin,
    protocol: window.location.protocol,
    isSecureContext: window.isSecureContext,
    indexedDBAvailable: typeof indexedDB !== 'undefined',
  }));
  recordStep('在同一隔离浏览器 profile 的新页面重新进入应用', persistenceOrigin);
  if (persistenceOrigin.origin !== new URL(baseURL).origin || !persistenceOrigin.indexedDBAvailable) {
    throw new Error('重新进入应用后的浏览器来源无效，拒绝把存储隔离检查误判为通过。');
  }

  const afterReload = await readFixtureDatabase(page);
  const reloadedBranch = afterReload.find(entry => entry.isBranch);
  const reloadedRoot = afterReload.find(entry => entry.id === 'p3-e2e-root');
  assert.equal(afterReload.length, 7, '刷新后数据库记录数量变化，疑似持久化污染');
  const reloadedIds = afterReload.map(entry => entry.id).sort();
  assert.deepEqual(
    reloadedIds,
    ['p3-e2e-root', branchEntry.id, secondBranchEntry.id, nestedEntry.id, thirdLevelEntry.id, 'p3-e2e-nested', 'p3-e2e-nested-third'].sort(),
    '刷新后出现缺失或非预期的剧情记录',
  );
  const reloadedUiNestedBranch = afterReload.find(entry => entry.id === nestedEntry.id);
  assert.equal(reloadedUiNestedBranch?.parentId, branchEntry.id, '真实 UI 创建的二级世界父级关系未跨页面持久化');
  assert.equal(reloadedUiNestedBranch?.rootId, 'p3-e2e-root', '真实 UI 创建的二级世界主线归属未跨页面持久化');
  const reloadedUiThirdLevel = afterReload.find(entry => entry.id === thirdLevelEntry.id);
  assert.equal(reloadedUiThirdLevel?.parentId, nestedEntry.id, '真实 UI 创建的三级世界父级关系未跨页面持久化');
  assert.equal(reloadedUiThirdLevel?.rootId, 'p3-e2e-root', '真实 UI 创建的三级世界主线归属未跨页面持久化');
  const reloadedNestedBranch = afterReload.find(entry => entry.id === 'p3-e2e-nested');
  assert.equal(reloadedNestedBranch?.parentId, branchEntry.id, '嵌套世界父级关系未跨页面持久化');
  assert.equal(reloadedNestedBranch?.rootId, 'p3-e2e-root', '嵌套世界主线归属未跨页面持久化');
  assert.equal(reloadedNestedBranch?.categoryId, expectedCategory.id, '嵌套世界分类未跨页面持久化');
  const reloadedThirdLevel = afterReload.find(entry => entry.id === 'p3-e2e-nested-third');
  assert.equal(reloadedThirdLevel?.parentId, 'p3-e2e-nested', '三级嵌套父级关系未跨页面持久化');
  assert.equal(reloadedThirdLevel?.rootId, 'p3-e2e-root', '三级嵌套主线归属未跨页面持久化');
  const reloadedApprovedBranch = afterReload.find(entry => entry.id === branchEntry.id);
  const reloadedOptOutBranch = afterReload.find(entry => entry.id === secondBranchEntry.id);
  assert.equal(reloadedApprovedBranch?.worldStatus, 'returned');
  assert.equal(reloadedApprovedBranch?.categoryId, expectedCategory.id);
  assert.ok(reloadedApprovedBranch?.tagIds?.includes(expectedTag.id));
  assert.equal(reloadedOptOutBranch?.worldStatus, 'returned');
  assert.ok(reloadedRoot?.returnNotes?.some(note => note.sourceBranchId === branchEntry.id));
  assert.equal(reloadedRoot?.carryoverRecords?.length, 1);
  assert.ok(reloadedRoot?.carryoverRecords?.some(item => item.sourceBranchId === branchEntry.id && item.decision === 'applied'));
  evidence.database.afterReload = afterReload;
  await capture(page, '11-after-reload-home.png');
  recordStep('刷新后数据库记录数量、世界状态、分类、标签和返回记录保持一致');

  await clickAppEntry(page);
  await page.getByRole('heading', { name: '选择见面对象' }).waitFor({
    state: 'visible',
    timeout: 20000,
  });
  await openStorySurface(page);
  await openCompass(page);
  await page.getByPlaceholder('搜索世界、身份、状态标签…').fill('P3拒绝带回分支');
  await page.getByText('P3拒绝带回分支', { exact: false }).first().waitFor({
    state: 'visible',
    timeout: 12000,
  });
  await capture(page, '12-reopened-compass-after-reload.png');
  recordStep('刷新后重新进入造梦罗盘，仍可搜索定位已返回分支');

  // Deleting a nested branch removes its descendants only; the parent, siblings
  // and other nested trees must remain. Deleting the root then removes its
  // complete family, using the same real UI confirmation flow.
  await page.getByPlaceholder('搜索世界、身份、状态标签…').fill('');
  const deletableNestedRow = page.locator('[data-testid="branch-world-row"]')
    .filter({ hasText: 'P3真实二级嵌套世界' });
  await deletableNestedRow.waitFor({ state: 'visible', timeout: 12000 });
  await clickVisible(
    deletableNestedRow.getByRole('button', { name: /删除分支/ }),
    '打开真实二级分支的子树删除确认',
  );
  const subtreeDialog = page.getByRole('dialog');
  await subtreeDialog.getByRole('heading', { name: '删除这个分支及其后代？' }).waitFor({ state: 'visible' });
  assert.match(await subtreeDialog.innerText(), /2 条剧情记录/);
  await clickVisible(subtreeDialog.getByRole('button', { name: '删除分支及后代' }), '确认仅删除二级分支与三级后代');
  await subtreeDialog.waitFor({ state: 'hidden', timeout: 20000 });
  const rootStoryRow = page.locator('[data-testid="story-entry-row"][data-story-entry-id="p3-e2e-root"]');
  await rootStoryRow.waitFor({ state: 'visible', timeout: 12000 });
  await page.waitForTimeout(500);
  let afterSubtreeDelete = await readFixtureDatabase(page);
  const subtreeDeleteDiagnostics = await readStoryTheaterPersistenceDiagnostics(page);
  recordStep('二级子树删除后的应用数据库、原生 IndexedDB 与页面状态诊断', subtreeDeleteDiagnostics);
  assert.equal(afterSubtreeDelete.length, 5, '删除二级分支子树后剧情记录数量不符合预期');
  assert.deepEqual(
    afterSubtreeDelete.map(entry => entry.id).sort(),
    ['p3-e2e-root', branchEntry.id, secondBranchEntry.id, 'p3-e2e-nested', 'p3-e2e-nested-third'].sort(),
    '删除二级分支时误删了主线、上级或兄弟分支',
  );
  assert.equal(afterSubtreeDelete.find(entry => entry.id === branchEntry.id)?.parentId, 'p3-e2e-root');
  assert.equal(afterSubtreeDelete.find(entry => entry.id === 'p3-e2e-nested-third')?.parentId, 'p3-e2e-nested');
  evidence.database.afterNestedSubtreeDelete = afterSubtreeDelete;
  await capture(page, '13-nested-subtree-deleted-siblings-preserved.png');
  recordStep('真实 UI 删除二级分支时同步删除三级后代，并保留主线、上级、兄弟分支及其他嵌套树');

  await clickVisible(rootStoryRow.getByRole('button', { name: /删除剧情/ }), '打开主线及其全部分支树删除确认');
  const rootDeleteDialog = page.locator('div[role="dialog"][aria-labelledby="delete-story-title"]');
  await rootDeleteDialog.getByRole('heading', { name: '删除这条主线及全部分支？' }).waitFor({ state: 'visible' });
  assert.match(await rootDeleteDialog.innerText(), /5 条剧情记录/);
  await clickVisible(rootDeleteDialog.getByRole('button', { name: '删除主线及分支树' }), '确认删除完整主线家族');

  // The confirmation surface stays open while deletion is processing. Do not
  // treat a transient empty app-side read as completion: wait for the actual
  // delete handler to close its confirmation surface, and safely preserve any
  // separately linked Daily Archive snapshots if their choice prompt appears.
  const linkedArchiveChoices = [];
  const deleteDeadline = Date.now() + 60000;
  while (Date.now() < deleteDeadline) {
    const linkedArchiveDialog = page.locator('dialog[aria-label="同步删除日度记忆"]');
    if (await linkedArchiveDialog.isVisible().catch(() => false)) {
      const preserveSnapshot = linkedArchiveDialog.getByRole('button', {
        name: '否，取消链接并保留原始快照',
        exact: true,
      });
      await clickVisible(preserveSnapshot, '保留独立日度记忆快照并仅解除来源链接');
      linkedArchiveChoices.push('keep_snapshot_unlink_source');
      recordStep('主线家族删除期间保留独立日度记忆快照，仅解除过期剧情来源链接');
      continue;
    }
    if (!(await rootDeleteDialog.isVisible().catch(() => false))) break;
    await page.waitForTimeout(250);
  }
  await rootDeleteDialog.waitFor({ state: 'hidden', timeout: 10000 });
  const rootDeleteDiagnostics = await readStoryTheaterPersistenceDiagnostics(page);
  const afterFamilyDelete = await readFixtureDatabase(page);
  evidence.database.afterMainlineFamilyDelete = {
    rawEntries: afterFamilyDelete,
    diagnostics: rootDeleteDiagnostics,
    linkedArchiveChoices,
  };
  recordStep('主线整树删除结束后的应用数据库、原生 IndexedDB 与页面状态诊断', {
    ...rootDeleteDiagnostics,
    rawEntryIds: afterFamilyDelete.map(entry => entry.id).sort(),
    linkedArchiveChoices,
  });
  await capture(page, '14-mainline-family-deleted.png');
  assert.equal(rootDeleteDiagnostics.appDatabaseCount, 0, '删除主线结束后应用数据库仍有剧情记录');
  assert.ok(
    rootDeleteDiagnostics.stores.length > 0 && rootDeleteDiagnostics.stores.every(store => store.count === 0),
    '删除主线结束后原生 IndexedDB 的 story_theaters 存储仍有记录',
  );
  assert.equal(rootDeleteDiagnostics.pageStoryRows.length, 0, '删除主线结束后页面仍渲染剧情行');
  assert.equal(afterFamilyDelete.length, 0, '删除主线结束后原生 IndexedDB 仍有分支残留');
  assert.ok(
    rootDeleteDiagnostics.visibleToastText.some(text => /已按后代优先顺序删除 5 条剧情记录/.test(text)),
    '主线整树删除没有显示完整成功结果',
  );
  recordStep('真实 UI 删除主线时，5 条剧情记录均从应用数据库和原生 IndexedDB 删除；关联日度记忆快照不被误删');

  const storyMemoryIsolationAudit = await page.evaluate(async () => {
    const [story, contextModule] = await Promise.all([
      import(new URL('/utils/storyTheater.ts', window.location.href).href),
      import(new URL('/utils/context.ts', window.location.href).href),
    ]);
    const now = new Date();
    const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const profile = {
      id: 'p3-browser-story-memory-isolation',
      name: 'P3隔离验收角色',
      systemPrompt: '仅用于验证 ContextBuilder 来源隔离。',
      memoryPalaceEnabled: false,
      activeMemoryMonths: [monthKey],
      mountedWorldbooks: [],
      memories: [
        { id: 'p3-ordinary-daily', date: monthKey + '-01', summary: 'P3普通日常记忆保留', mood: 'palace' },
        { id: 'p3-story-source', date: monthKey + '-01', summary: 'P3旧世来源引用记忆不得进入提示词', mood: 'palace', storySourceRefs: [{ storyId: 'story-p3', generationId: 'old-life', branchId: 'old-branch', messageId: 501 }] },
        { id: 'p3-legacy-story', date: monthKey + '-01', summary: 'P3旧版story mood记忆不得进入提示词', mood: 'story' },
        { id: 'p3-linked-story', date: monthKey + '-01', summary: 'P3链接Story节点记忆不得进入提示词', mood: 'palace', palaceMemoryId: 'p3-story-node' },
      ],
      refinedMemories: { [monthKey]: 'P3不透明月度故事摘要不得进入提示词' },
    };
    const memoryProjection = story.buildStoryTheaterCharacterMemoryProjection(profile, new Set(['p3-story-node']));
    const actor = { ...profile, ...memoryProjection };
    const core = await contextModule.ContextBuilder.buildCoreContext(
      actor,
      { id: 'p3-browser-memory-user', name: 'P3验收用户', bio: '' },
      true,
      undefined,
      { skipUserProfile: true },
      { skipTimeAwareness: true },
      { skipRoomPlates: true },
    );
    const recentMessages = story.filterStoryTheaterMirrorsFromUnscopedRecentContext([
      { id: 1, role: 'assistant', content: 'P3普通最近聊天', timestamp: 1, metadata: { source: 'chat' } },
      { id: 2, role: 'assistant', content: 'P3旧世镜像不得进入最近历史', timestamp: 2, metadata: { source: 'story_theater_memory', theaterId: 'old-life', theaterCentralId: 900 } },
      { id: 3, role: 'assistant', content: 'P3旧版镜像不得进入最近历史', timestamp: 3, metadata: { memoryStoryScope: { storyId: 'story-p3', generationId: 'old-life', branchId: 'old-branch' }, theaterCentralId: 901 } },
    ]);
    return {
      ordinaryDailyMemoryVisible: core.includes('P3普通日常记忆保留'),
      sourceBackedStoryHidden: !core.includes('P3旧世来源引用记忆不得进入提示词'),
      legacyStoryMoodHidden: !core.includes('P3旧版story mood记忆不得进入提示词'),
      palaceLinkedStoryHidden: !core.includes('P3链接Story节点记忆不得进入提示词'),
      opaqueMonthlySummaryHidden: !core.includes('P3不透明月度故事摘要不得进入提示词'),
      filteredRecentIds: recentMessages.map(message => message.id),
    };
  });
  evidence.storyMemoryIsolation = storyMemoryIsolationAudit;
  recordStep('真实 ContextBuilder 提示词核对：保留普通日常记忆并隔离 Story 日志、旧版剧情摘要及旧世镜像', storyMemoryIsolationAudit);
  assert.equal(storyMemoryIsolationAudit.ordinaryDailyMemoryVisible, true, '普通日常记忆被意外清空');
  assert.equal(storyMemoryIsolationAudit.sourceBackedStoryHidden, true, 'Story 来源引用日度记忆仍绕过 Epistemic 过滤');
  assert.equal(storyMemoryIsolationAudit.legacyStoryMoodHidden, true, '旧版 Story mood 日度记忆仍进入提示词');
  assert.equal(storyMemoryIsolationAudit.palaceLinkedStoryHidden, true, '关联 Story MemoryNode 的日度记忆仍进入提示词');
  assert.equal(storyMemoryIsolationAudit.opaqueMonthlySummaryHidden, true, '不透明月度总结仍绕过来源授权进入提示词');
  assert.deepEqual(storyMemoryIsolationAudit.filteredRecentIds, [1], '旧世 Story 镜像仍留在未限定范围的最近历史');
  await capture(page, '15-story-memory-epistemic-context-isolation.png');

  const branchStateRevisionAudit = await page.evaluate(async () => {
    const { applyBranchStateUpdates } = await import(new URL('/utils/storyBranchWorld.ts', window.location.href).href);
    const participants = [{ id: 'p3-state-actor', name: 'P3状态验收角色' }];
    const original = applyBranchStateUpdates([], {
      add: [{ participantId: 'p3-state-actor', label: '原回复状态' }], resolve: [],
    }, participants, 10, { messageId: 100, revision: 1 });
    const originalTag = original.find(tag => tag.label === '原回复状态');
    const withReplacement = applyBranchStateUpdates(original, {
      add: [{ participantId: 'p3-state-actor', label: '旧版新增状态' }],
      resolve: [{ participantId: 'p3-state-actor', label: '原回复状态' }],
    }, participants, 20, { messageId: 200, revision: 1 });
    const afterReroll = applyBranchStateUpdates(withReplacement, { add: [], resolve: [] },
      participants, 30, { messageId: 200, revision: 2, supersedesRevision: 1 });
    return {
      originalTagWasCreated: originalTag?.sourceMessageId === 100 && originalTag?.sourceRevision === 1,
      priorResolutionWasReversed: afterReroll.find(tag => tag.label === '原回复状态')?.active === true,
      supersededAdditionWasDisabled: afterReroll.find(tag => tag.label === '旧版新增状态')?.active === false,
      supersededAdditionKeptProvenance: afterReroll.find(tag => tag.label === '旧版新增状态')?.sourceRevision === 1,
    };
  });
  evidence.branchStateRevisionRollback = branchStateRevisionAudit;
  recordStep('真实 Chromium 加载应用模块，核验重生成只撤销原回复 revision 的状态增删', branchStateRevisionAudit);
  assert.deepEqual(branchStateRevisionAudit, {
    originalTagWasCreated: true,
    priorResolutionWasReversed: true,
    supersededAdditionWasDisabled: true,
    supersededAdditionKeptProvenance: true,
  }, '分支状态未按原回复 revision 精确回滚');

  if (evidence.pageErrors.length > 0) {
    throw new Error('浏览器出现未处理异常：\n' + evidence.pageErrors.join('\n'));
  }

  evidence.finishedAt = new Date().toISOString();
  evidence.result = 'passed';
  await writeFile(path.join(artifactDir, 'evidence.json'), JSON.stringify(evidence, null, 2));
  console.log('[P3-E2E] PASS: Dream Compass navigation, nested branch lifecycle, classification/tags, structured carryover, persistence, subtree deletion and complete family deletion.');
} catch (error) {
  evidence.finishedAt = new Date().toISOString();
  evidence.result = 'failed';
  evidence.error = String(error?.stack || error);
  await writeFile(path.join(artifactDir, 'evidence.json'), JSON.stringify(evidence, null, 2)).catch(() => {});
  if (page) {
    await page.screenshot({
      path: path.join(artifactDir, 'failure.png'),
      fullPage: true,
    }).catch(() => {});
  }
  console.error('[P3-E2E] FAIL', error);
  process.exitCode = 1;
} finally {
  if (context) {
    await context.tracing.stop({ path: path.join(artifactDir, 'trace.zip') }).catch(() => {});
    await context.close().catch(() => {});
  }
  if (browser) await browser.close().catch(() => {});
}
