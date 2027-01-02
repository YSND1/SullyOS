import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const baseURL = process.env.BASE_URL || 'http://127.0.0.1:4173';
const artifactDir = path.resolve(process.env.STORY_IMAGE_ARTIFACT_DIR || 'artifacts/story-image-browser');
const fixtureId = 'e2e-story-image-roundtrip';
const fixtureTitle = 'E2E剧情图片持久化验收';
const textPrompt = '请根据这两张测试图片推进剧情，并描述你看到的内容。';
const mockedReply = '浏览器模拟模型已收到图片并完成剧情回复。';
const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1l8AAAAASUVORK5CYII=';

await mkdir(artifactDir, { recursive: true });
const playwrightRoot = process.env.PLAYWRIGHT_PACKAGE_ROOT || 'node_modules/playwright';
const { chromium } = await import(pathToFileURL(path.join(playwrightRoot, 'index.mjs')).href);
const evidence = {
  commit: process.env.STORY_IMAGE_TEST_COMMIT || 'unknown',
  baseURL, fixtureId, fixtureTitle,
  startedAt: new Date().toISOString(),
  browser: { serviceWorkers: process.env.STORY_IMAGE_SERVICE_WORKERS || 'allow' }, steps: [], requests: [], console: [], expectedConsoleErrors: [], pageErrors: [], failedRequests: [], navigations: [], lifecycle: [], cdp: [], database: {},
};
function record(name, detail = {}) {
  evidence.steps.push({ name, at: new Date().toISOString(), ...detail });
  console.log('[STORY-IMAGE-E2E] ' + name + ' ' + JSON.stringify(detail));
}
async function capture(page, name) {
  await page.screenshot({ path: path.join(artifactDir, name), fullPage: true, animations: 'disabled' });
}
async function clickVisible(locator, label) {
  const count = await locator.count();
  for (let i = 0; i < count; i++) {
    const item = locator.nth(i);
    if (await item.isVisible().catch(() => false)) {
      await item.click({ timeout: 15000 });
      return;
    }
  }
  throw new Error('找不到可见控件：' + label + '（匹配数 ' + count + '）');
}
async function waitForDateAppEntry(page) {
  // Startup gates may arrive asynchronously. Handle them in their real UI
  // order, and unlock through the app's actual clickable surface rather than
  // a hard-coded simulator coordinate.
  const deadline = Date.now() + 45000;
  const dateApp = page.locator('[data-launcher-item="date"]');

  while (Date.now() < deadline) {
    const sourceNotice = page.getByText('版本来源提醒', { exact: true });
    const sourceBody = page.getByText('无法确认当前使用的糯米机是否为官方版本。', { exact: true });
    if (await sourceNotice.isVisible().catch(() => false) ||
        await sourceBody.isVisible().catch(() => false)) {
      const confirmation = page.getByRole('button').filter({ hasText: /^确定/ });
      await confirmation.first().waitFor({ state: 'visible', timeout: 8000 });
      await page.waitForFunction(() => Array.from(document.querySelectorAll('button')).some(button =>
        /确定/.test(button.innerText || '') && !button.disabled &&
        button.getBoundingClientRect().width > 0 && button.getBoundingClientRect().height > 0
      ), null, { timeout: 20000 });
      await clickVisible(confirmation, '等待倒计时后确认版本来源提醒');
      record('等待来源提醒倒计时结束并通过真实确认控件');
      await page.waitForTimeout(350);
      continue;
    }

    const welcomeEntry = page.getByText('轻触进入', { exact: true });
    if (await welcomeEntry.isVisible().catch(() => false)) {
      await clickVisible(welcomeEntry, '进入 SullyOS 欢迎页');
      record('通过真实按钮进入欢迎页');
      await page.waitForTimeout(500);
      continue;
    }

    const pageText = await page.locator('body').innerText().catch(() => '');
    if (pageText.toLowerCase().includes('tap to unlock')) {
      const lockScreenRoot = page.locator('div.cursor-pointer').filter({
        hasText: /tap to unlock/i,
      });
      const matchingRoots = await lockScreenRoot.count();
      record('检测到锁屏，定位真实解锁点击容器', { matchingRoots });
      if (matchingRoots === 0) {
        throw new Error('页面显示 Tap to Unlock，但没有找到真实解锁点击容器。');
      }
      await clickVisible(lockScreenRoot, '点击真实锁屏容器触发 unlock()');
      await page.waitForFunction(
        () => !(document.body?.innerText || '').toLowerCase().includes('tap to unlock'),
        null,
        { timeout: 12000 },
      );
      record('真实锁屏容器已触发解锁，Tap to Unlock 文案消失');
      await page.waitForTimeout(300);
      continue;
    }

    const usageAccept = page.getByRole('button', { name: '我已知悉，继续使用', exact: true });
    if (await usageAccept.isVisible().catch(() => false)) {
      await clickVisible(usageAccept, '确认使用与授权说明（仅隔离测试会话）');
      await page.getByText('使用与授权说明', { exact: true }).waitFor({ state: 'hidden', timeout: 10000 });
      record('通过桌面启动后的使用与授权说明');
      continue;
    }

    const tutorialSkip = page.getByRole('button', { name: '直接跳过引导', exact: true });
    if (await tutorialSkip.isVisible().catch(() => false)) {
      await clickVisible(tutorialSkip, '在隔离测试会话中跳过首次使用引导');
      await page.getByText(/为了您的使用体验/i).waitFor({ state: 'hidden', timeout: 10000 });
      record('通过真实 UI 跳过首次使用引导');
      continue;
    }

    const receiptNotice = page.getByRole('dialog').filter({
      hasText: '11月打赏报告已出，快来看看吧！',
    });
    if (await receiptNotice.isVisible().catch(() => false)) {
      const close = receiptNotice.getByRole('button', {
        name: '关闭11月打赏报告已出，快来看看吧！', exact: true,
      });
      await clickVisible(close, '关闭启动阶段的打赏报告说明，不触发其他操作');
      await receiptNotice.waitFor({ state: 'hidden', timeout: 10000 });
      record('关闭启动阶段的打赏报告说明', { donationActionInvoked: false });
      continue;
    }

    const queuedNotice = page.locator('dialog.november-notice[open]').first();
    if (await queuedNotice.isVisible().catch(() => false)) {
      const close = queuedNotice.locator('button[aria-label^="关闭"]').first();
      if (!(await close.count())) {
        throw new Error('发现启动公告，但没有明确关闭按钮，拒绝触发其他公告操作。');
      }
      await clickVisible(close, '关闭排队的启动公告');
      await queuedNotice.waitFor({ state: 'hidden', timeout: 10000 });
      record('关闭一条排队的启动公告');
      continue;
    }

    if (await dateApp.isVisible().catch(() => false)) {
      record('见面桌面图标已可见');
      return;
    }
    await page.waitForTimeout(300);
  }

  const diagnostics = await page.evaluate(() => ({
    bodyText: (document.body?.innerText || '').slice(0, 3000),
    dialogs: Array.from(document.querySelectorAll('dialog')).map(dialog => ({
      open: dialog.open, text: (dialog.innerText || '').slice(0, 500),
    })),
    launcherItems: Array.from(document.querySelectorAll('[data-launcher-item]')).map(element => ({
      id: element.getAttribute('data-launcher-item'),
      visible: Boolean(element.getClientRects().length),
      text: (element.innerText || '').trim().slice(0, 100),
    })).slice(0, 40),
  }));
  throw new Error('应用在等待 45 秒后仍没有显示“见面/约会”入口：' + JSON.stringify(diagnostics));
}
async function enterStory(page) {
  await clickVisible(page.getByRole('button').filter({ hasText: fixtureTitle }).first(), '打开图片验收剧情');
  await page.locator('textarea.meeting-story-input').waitFor({ state: 'visible', timeout: 20000 });
}
async function enterDateStorySurface(page) {
  await waitForDateAppEntry(page);
  const choices = [
    page.getByRole('button', { name: /^见面$/ }),
    page.getByRole('button', { name: /见面/ }),
    page.getByRole('button', { name: /^约会$/ }),
    page.getByText('见面', { exact: true }),
  ];
  let opened = false;
  for (const choice of choices) {
    if (!await choice.count()) continue;
    try { await clickVisible(choice, '打开见面应用'); opened = true; break; } catch {}
  }
  if (!opened) throw new Error('首页没有找到“见面”应用入口：' + (await page.locator('body').innerText()).slice(0, 3000));
  await page.getByRole('heading', { name: '选择见面对象' }).waitFor({ state: 'visible', timeout: 20000 });
  await clickVisible(page.getByRole('button', { name: '剧情', exact: true }), '打开剧情面板');
  await page.getByRole('button', { name: '分支世界索引' }).waitFor({ state: 'visible', timeout: 20000 });
  await enterStory(page);
}
async function readStoryRows(page) {
  return page.evaluate(async ({ fixtureId }) => {
    const { DB } = await import('/utils/db.ts');
    const rows = await DB.getMessagesByCharId('story-theater:' + fixtureId, true);
    return rows
      .filter(row => row.metadata?.source === 'story_theater' && row.metadata?.theaterId === fixtureId)
      .sort((a, b) => a.id - b.id)
      .map(row => ({
        id: row.id, role: row.role, type: row.type, content: String(row.content || ''),
        timestamp: row.timestamp, metadata: row.metadata || {},
      }));
  }, { fixtureId });
}
async function seedFixture(page) {
  return page.evaluate(async ({ fixtureId, fixtureTitle }) => {
    const { DB } = await import('/utils/db.ts');
    const { createStoryTheaterDraft } = await import('/utils/storyTheater.ts');
    const before = await DB.getStoryTheaters();
    if (before.length !== 0) throw new Error('隔离浏览器剧情库非空，拒绝污染已有 fixture。');
    let characters = await DB.getAllCharacters();
    if (characters.length === 0) {
      const testCharacter = {
        id: 'e2e-story-image-character',
        name: '浏览器验收角色',
        avatar: '',
        description: '仅用于隔离 Chromium 验收，不代表真实角色。',
        systemPrompt: '你是浏览器验收中的虚构角色。请用简短文字回应用户提供的图片。',
        memories: [],
        lipSyncParameterIds: [],
        actions: [],
      };
      await DB.saveCharacter(testCharacter);
      characters = await DB.getAllCharacters();
    }
    if (characters.length === 0) throw new Error('无法在隔离 IndexedDB 中保存验收角色。');
    const character = characters[0];
    const now = Date.now();
    const entry = createStoryTheaterDraft(now);
    Object.assign(entry, {
      id: fixtureId, title: fixtureTitle,
      premise: '仅用于独立 Chromium 浏览器验证的剧情图片附件流程。',
      openingMode: 'user', mask: { type: 'user' }, characterIds: [character.id],
      writesToCharacterMemory: false, carryCharacterMemory: false,
      archiveStrategy: 'summary', archives: [], selectedWorldbookIds: [], updatedAt: now,
    });
    await DB.saveStoryTheater(entry);
    const after = await DB.getStoryTheaters();
    if (after.length !== 1 || after[0].id !== fixtureId) throw new Error('图片验收剧情 fixture 写入核验失败。');
    return { characterId: character.id, characterName: character.name, beforeCount: before.length, afterCount: after.length };
  }, { fixtureId, fixtureTitle });
}

let browser, context, page;
try {
  browser = await chromium.launch({ headless: true });
  context = await browser.newContext({
    viewport: { width: 430, height: 932 }, deviceScaleFactor: 1,
    isMobile: true, hasTouch: true, locale: 'zh-CN', timezoneId: 'America/New_York',
    serviceWorkers: process.env.STORY_IMAGE_SERVICE_WORKERS === 'block' ? 'block' : 'allow',
  });
  // A mock-compatible API endpoint prevents any real provider call or credential use.
  await context.addInitScript(() => {
    // Playwright also runs init scripts in the page's initial opaque about:blank
    // document. Accessing localStorage there throws SecurityError and pollutes
    // page-error evidence before the app has even navigated to its real origin.
    if (location.origin === 'null') return;
    try {
      localStorage.setItem('os_api_config', JSON.stringify({
        baseUrl: location.origin + '/mock/v1',
        apiKey: 'isolated-browser-test-only',
        model: 'story-image-browser-mock',
        stream: false,
      }));
    } catch (error) {
      console.warn('[STORY-IMAGE-E2E] mock API config init skipped for opaque origin', String(error));
    }
  });
  await context.tracing.start({ screenshots: true, snapshots: true, sources: true });
  page = await context.newPage();
  page.on('console', message => {
    if (message.type() !== 'error') return;
    const value = message.text().slice(0, 1000);
    if (value.includes('E2E injected second-image IndexedDB write failure')) {
      evidence.expectedConsoleErrors.push(value);
      return;
    }
    evidence.console.push(value);
  });
  page.on('framenavigated', frame => {
    if (frame === page.mainFrame()) evidence.navigations.push({ at: new Date().toISOString(), url: frame.url() });
  });
  page.on('crash', () => evidence.lifecycle.push({ at: new Date().toISOString(), event: 'page-crash' }));
  page.on('close', () => evidence.lifecycle.push({ at: new Date().toISOString(), event: 'page-close' }));
  const cdp = await context.newCDPSession(page);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Network.enable');
  for (const event of ['Page.frameRequestedNavigation', 'Page.frameNavigated', 'Inspector.targetCrashed', 'Runtime.exceptionThrown']) {
    cdp.on(event, payload => evidence.cdp.push({ at: new Date().toISOString(), event, payload: JSON.parse(JSON.stringify(payload)).slice?.(0, 2000) ?? payload }));
  }
  cdp.on('Network.requestWillBeSent', payload => {
    if (payload.type === 'Document' || payload.request.url === 'about:blank') evidence.cdp.push({ at: new Date().toISOString(), event: 'Network.requestWillBeSent', url: payload.request.url, type: payload.type, initiator: payload.initiator });
  });
  await page.addInitScript(() => {
    const lifecycleKey = '__storyImageLifecycle_v2';
    const record = (event) => {
      try {
        const entries = JSON.parse(localStorage.getItem(lifecycleKey) || '[]');
        entries.push({ event, at: Date.now(), href: location.href, visibility: document.visibilityState,
          stack: /^(window\\.(?:open|close)|document\\.(?:open|write|close))/.test(event) ? new Error().stack : undefined });
        localStorage.setItem(lifecycleKey, JSON.stringify(entries.slice(-40)));
      } catch {}
    };
    const originalClose = window.close.bind(window);
    const originalOpen = window.open.bind(window);
    const originalDocumentOpen = document.open.bind(document);
    const originalDocumentWrite = document.write.bind(document);
    const originalDocumentClose = document.close.bind(document);
    window.close = function () { record('window.close'); return originalClose(); };
    window.open = function (...args) { record('window.open:' + String(args[0] || '').slice(0, 200)); return originalOpen(...args); };
    document.open = function (...args) { record('document.open'); return originalDocumentOpen(...args); };
    document.write = function (...args) { record('document.write'); return originalDocumentWrite(...args); };
    document.close = function (...args) { record('document.close'); return originalDocumentClose(...args); };
    try {
      const hrefDescriptor = Object.getOwnPropertyDescriptor(Location.prototype, 'href');
      if (hrefDescriptor?.get && hrefDescriptor?.set) Object.defineProperty(Location.prototype, 'href', {
        configurable: hrefDescriptor.configurable, enumerable: hrefDescriptor.enumerable,
        get: hrefDescriptor.get,
        set(value) { record('location.href:' + String(value).slice(0, 200)); return hrefDescriptor.set.call(this, value); },
      });
    } catch {}
    for (const method of ['assign', 'replace', 'reload']) {
      const original = Location.prototype[method];
      if (typeof original === 'function') {
        try { Location.prototype[method] = function (...args) { record('location.' + method + ':' + String(args[0] || '').slice(0, 200)); return original.apply(this, args); }; } catch {}
      }
    }
    const originalPushState = history.pushState.bind(history);
    const originalReplaceState = history.replaceState.bind(history);
    history.pushState = function (...args) { record('history.pushState:' + String(args[2] || '').slice(0, 200)); return originalPushState(...args); };
    history.replaceState = function (...args) { record('history.replaceState:' + String(args[2] || '').slice(0, 200)); return originalReplaceState(...args); };
    addEventListener('submit', event => record('form-submit:' + String(event.target?.action || '').slice(0, 200)), true);
    new MutationObserver(records => {
      for (const mutation of records) for (const node of mutation.addedNodes || []) {
        if (node.nodeType === 1 && node.matches?.('meta[http-equiv="refresh" i]')) record('meta-refresh:' + node.content);
      }
    }).observe(document, { childList: true, subtree: true });
    addEventListener('beforeunload', () => record('beforeunload'));
    addEventListener('pagehide', event => record('pagehide:' + event.persisted));
    addEventListener('pageshow', event => record('pageshow:' + event.persisted));
    addEventListener('unhandledrejection', event => record('unhandledrejection:' + String(event.reason).slice(0, 300)));
    addEventListener('error', event => record('error:' + String(event.message || '').slice(0, 300)));
  });
  page.on('pageerror', error => evidence.pageErrors.push(String(error.stack || error).slice(0, 2000)));
  page.on('requestfailed', request => evidence.failedRequests.push({
    url: request.url().slice(0, 300), method: request.method(), error: request.failure()?.errorText || 'unknown',
  }));
  await page.route(/\/chat\/completions(?:\?.*)?$/, async route => {
    evidence.requests.push(route.request().postDataJSON());
    await route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({
        choices: [{ index: 0, message: { role: 'assistant', content: mockedReply }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 24, completion_tokens: 12, total_tokens: 36 },
      }),
    });
  });
  evidence.browser.version = browser.version();
  await page.goto(baseURL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  // Playwright starts with an opaque about:blank history entry. A same-URL
  // goto is optimized as a reload and does not replace that predecessor, so
  // seed a distinct same-origin entry before landing on the canonical app URL.
  await page.goto(baseURL + '?__e2e_history_seed=1', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.goto(baseURL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  record('建立与真实浏览器直达访问等价的同源历史基线', { historyLength: await page.evaluate(() => history.length) });
  await page.locator('body').waitFor({ state: 'visible', timeout: 30000 });
  await page.waitForTimeout(1800);
  // First-use devices must complete the actual consent UI before App mounts.
  // Exercise the same checkbox/button path as a real new user; do not bypass the gate.
  const consentHeading = page.getByRole('heading', { name: '使用前请确认', exact: true });
  if (await consentHeading.count()) {
    const consentCheckbox = page.getByRole('checkbox', {
      name: '我已年满 18 周岁，并已阅读并同意《用户协议》和《隐私政策》',
    });
    await consentCheckbox.waitFor({ state: 'visible', timeout: 10000 });
    await consentCheckbox.click();
    const acceptButton = page.getByRole('button', { name: '同意并继续', exact: true });
    // Playwright click auto-waits for the consent button to become enabled.
    await acceptButton.click({ timeout: 10000 });
    await consentHeading.waitFor({ state: 'detached', timeout: 10000 });
    record('通过首次启动确认页面的真实勾选和同意按钮进入应用');
  }
  await waitForDateAppEntry(page);
  await capture(page, '01-home-fresh-profile.png');
  record('在全新 Chromium profile 中打开 SullyOS');

  const seeded = await seedFixture(page);
  evidence.database.seed = seeded;
  record('确认隔离剧情库为空，并在 IndexedDB 中创建专用验收角色和剧情', seeded);
  // Refresh OSContext after seeding so the newly-created isolated character is
  // loaded into React state before DateApp evaluates story participation.
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.locator('body').waitFor({ state: 'visible', timeout: 30000 });
  await page.waitForTimeout(1800);
  await enterDateStorySurface(page);
  await page.waitForTimeout(500);
  await capture(page, '02-story-session-before-upload.png');
  record('通过真实应用入口进入剧情会话', { characterId: seeded.characterId });

  await page.getByRole('button', { name: '添加图片' }).click();
  const fileInput = page.locator('input[type="file"][accept="image/*"][multiple]');
  await fileInput.setInputFiles([
    { name: 'story-e2e-one.png', mimeType: 'image/png', buffer: Buffer.from(pngBase64, 'base64') },
    { name: 'story-e2e-two.png', mimeType: 'image/png', buffer: Buffer.from(pngBase64, 'base64') },
  ]);
  const dialog = page.getByRole('dialog', { name: '发送相册图片' });
  await dialog.waitFor({ state: 'visible', timeout: 10000 });
  await capture(page, '03-photo-send-confirmation.png');
  await clickVisible(dialog.getByRole('button', { name: '发送', exact: true }), '确认发送测试图片');
  await page.getByText('story-e2e-one.png · 压缩', { exact: true }).waitFor({ state: 'visible', timeout: 10000 });
  await page.getByText('story-e2e-two.png · 压缩', { exact: true }).waitFor({ state: 'visible', timeout: 10000 });
  await page.locator('textarea.meeting-story-input').fill(textPrompt);
  await capture(page, '04-two-images-selected.png');
  record('通过真实相册选择器选中两张图片，并保留默认压缩选项');

  // Fail exactly the second image message once: text + first image must remain durable.
  await page.evaluate(async () => {
    const { DB } = await import('/utils/db.ts');
    const original = DB.saveMessageOnce.bind(DB);
    let failed = false;
    DB.saveMessageOnce = async (deliveryId, message) => {
      if (!failed && deliveryId.endsWith(':image:2')) {
        failed = true;
        window.__storyImageInjectedFailure = true;
        throw new Error('E2E injected second-image IndexedDB write failure');
      }
      return original(deliveryId, message);
    };
  });
  await page.getByTitle('发送图片并推进剧情').click();
  await page.waitForFunction(() => window.__storyImageInjectedFailure === true, { timeout: 15000 });
  assert.ok(evidence.expectedConsoleErrors.some(value => value.includes('E2E injected second-image IndexedDB write failure')), '必须观察到预期的第二张图片写入故障注入');
  const interrupted = await readStoryRows(page);
  const interruptedText = interrupted.find(row => row.type === 'text' && row.role === 'user');
  const interruptedImages = interrupted.filter(row => row.type === 'image' && row.role === 'user');
  assert.ok(interruptedText, '中断时没有持久化文字楼层');
  assert.equal(interruptedImages.length, 1, '注入第二张图片失败后，应只持久化第一张图片');
  assert.equal(interruptedText.metadata.theaterImageIncomplete, true, '中断的文字楼层必须标记为未完成');
  assert.equal(interruptedImages[0].metadata.theaterImageTurnId, interruptedText.metadata.theaterImageTurnId);
  evidence.database.afterInjectedFailure = interrupted.map(row => ({
    id: row.id, role: row.role, type: row.type,
    deliveryId: row.metadata.deliveryId, imageTurnId: row.metadata.theaterImageTurnId,
    incomplete: row.metadata.theaterImageIncomplete,
  }));
  await capture(page, '05-after-first-attempt-failed.png');
  record('模拟第二张图片写入中断，核对文字与第一张图片已保存且轮次标为未完成', {
    rows: interrupted.length, persistedImageRows: interruptedImages.length,
    incomplete: interruptedText.metadata.theaterImageIncomplete,
  });

  await page.getByTitle('发送图片并推进剧情').click();
  await page.getByText(mockedReply, { exact: false }).waitFor({ state: 'visible', timeout: 30000 });
  const completed = await readStoryRows(page);
  const textRows = completed.filter(row => row.role === 'user' && row.type === 'text' && row.metadata.theaterImageTurnId);
  const imageRows = completed.filter(row => row.role === 'user' && row.type === 'image');
  const assistantRows = completed.filter(row => row.role === 'assistant');
  assert.equal(textRows.length, 1, '重试后不得重复写入文字楼层');
  assert.equal(imageRows.length, 2, '重试后应恰好存在两张图片楼层');
  assert.equal(assistantRows.length, 1, '模拟模型回复应恰好保存一次');
  assert.equal(textRows[0].metadata.theaterImageIncomplete, false, '成功后图片轮次应标记为完整');
  assert.equal(imageRows[0].metadata.theaterImageTurnId, textRows[0].metadata.theaterImageTurnId);
  assert.equal(imageRows[1].metadata.theaterImageTurnId, textRows[0].metadata.theaterImageTurnId);
  assert.ok(imageRows.every(row => String(row.content).startsWith('blobref:')), '图片楼层应引用本地 BlobRef，而不是在消息正文存 base64');
  for (const row of imageRows) assert.ok(row.metadata.deliveryId, '每张图片楼层必须具有稳定 deliveryId');
  evidence.database.afterRetry = completed.map(row => ({
    id: row.id, role: row.role, type: row.type, deliveryId: row.metadata.deliveryId,
    imageTurnId: row.metadata.theaterImageTurnId, incomplete: row.metadata.theaterImageIncomplete,
    contentPrefix: row.type === 'image' ? String(row.content).slice(0, 24) : undefined,
  }));
  record('同一轮次重试成功；数据库只有一个文字楼层、两个图片楼层和一条模拟回复');

  assert.equal(evidence.requests.length, 1, '首次中断不应调用模型，成功重试只调用模型一次');
  const finalUserTurn = [...evidence.requests[0].messages].reverse().find(message => message.role === 'user');
  assert.ok(Array.isArray(finalUserTurn?.content), '带图片的用户轮次应作为多模态 content 发送');
  const sentImages = finalUserTurn.content.filter(part => part?.type === 'image_url');
  assert.equal(sentImages.length, 2, '模型请求应包含两张图片');
  assert.ok(sentImages.every(part => String(part.image_url?.url || '').startsWith('data:image/')), '模型请求必须包含可读取的图片数据');
  assert.ok(sentImages.every(part => !String(part.image_url?.url || '').startsWith('blobref:')));
  record('核对模型请求含两张 data:image 图片；本地 blobref 令牌未直接发送给模型');
  await capture(page, '06-completed-story-with-images.png');

  await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.locator('body').waitFor({ state: 'visible', timeout: 30000 });
  await page.waitForTimeout(1800);
  await enterDateStorySurface(page);
  await page.getByText(mockedReply, { exact: false }).waitFor({ state: 'visible', timeout: 15000 });
  const renderedImage = page.locator('.meeting-user-turn img').first();
  await renderedImage.waitFor({ state: 'visible', timeout: 15000 });
  const renderedSrc = await renderedImage.getAttribute('src');
  assert.ok(renderedSrc && !renderedSrc.startsWith('blobref:'), '刷新后图片应通过本地 Blob store 解析成可渲染地址');
  const afterReload = await readStoryRows(page);
  assert.equal(afterReload.filter(row => row.role === 'user' && row.type === 'text' && row.metadata.theaterImageTurnId).length, 1);
  assert.equal(afterReload.filter(row => row.role === 'user' && row.type === 'image').length, 2);
  assert.equal(afterReload.filter(row => row.role === 'assistant').length, 1);
  evidence.database.afterReload = afterReload.map(row => ({ id: row.id, role: row.role, type: row.type, deliveryId: row.metadata.deliveryId }));
  evidence.renderAfterReload = { srcResolved: true, imageVisible: true };
  await capture(page, '07-after-reload-images-restored.png');
  record('刷新页面后重新打开剧情，图片楼层和模型回复恢复显示，IndexedDB 行数保持不变');

  if (evidence.pageErrors.length > 0) throw new Error('浏览器出现未处理异常：' + evidence.pageErrors.join('\n'));
  if (evidence.console.length > 0) throw new Error('浏览器 console error：' + evidence.console.join('\n'));
  evidence.finishedAt = new Date().toISOString();
  evidence.result = 'passed';
  await writeFile(path.join(artifactDir, 'evidence.json'), JSON.stringify(evidence, null, 2));
  console.log('[STORY-IMAGE-E2E] PASS: multi-image upload, partial failure, idempotent retry, multimodal request, BlobRef rendering and reload persistence.');
} catch (error) {
  evidence.finishedAt = new Date().toISOString();
  evidence.result = 'failed';
  evidence.error = String(error?.stack || error);
  if (page && !page.isClosed()) {
    evidence.failureDiagnostics = await page.evaluate(() => {
      const safeStorage = (getStorage) => {
        try { const storage = getStorage(); return { keys: Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter(Boolean).slice(0, 80) }; }
        catch (error) { return { error: String(error) }; }
      };
      return {
        href: location.href, origin: location.origin, readyState: document.readyState,
        title: document.title, htmlLength: document.documentElement?.outerHTML?.length || 0,
        html: document.documentElement?.outerHTML?.slice(0, 12000) || '',
        rootChildren: Array.from(document.body?.children || []).map(node => ({ tag: node.tagName, id: node.id, className: String(node.className || '').slice(0, 200), text: (node.innerText || '').slice(0, 500) })),
        scriptCount: document.scripts.length, stylesheetCount: document.styleSheets.length,
        localStorage: safeStorage(() => localStorage), sessionStorage: safeStorage(() => sessionStorage),
        lifecycleEvents: (() => { try { return JSON.parse(localStorage.getItem('__storyImageLifecycle_v2') || '[]'); } catch (error) { return { error: String(error) }; } })(),
        serviceWorker: { supported: 'serviceWorker' in navigator, controller: Boolean(navigator.serviceWorker?.controller) },
      };
    }).catch(diagnosticError => ({ captureError: String(diagnosticError) }));
  }
  if (page && !page.isClosed() && page.url() === 'about:blank' && context) {
    const diagnosticPage = await context.newPage().catch(() => null);
    if (diagnosticPage) {
      await diagnosticPage.goto(baseURL, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
      evidence.lifecycleFromOrigin = await diagnosticPage.evaluate(() => {
        try { return JSON.parse(localStorage.getItem('__storyImageLifecycle_v2') || '[]'); }
        catch (error) { return { error: String(error) }; }
      }).catch(error => ({ error: String(error) }));
      await diagnosticPage.close().catch(() => {});
    }
  }
  await writeFile(path.join(artifactDir, 'evidence.json'), JSON.stringify(evidence, null, 2)).catch(() => {});
  if (page) await page.screenshot({ path: path.join(artifactDir, 'failure.png'), fullPage: true }).catch(() => {});
  console.error('[STORY-IMAGE-E2E] FAIL', error);
  process.exitCode = 1;
} finally {
  if (context) {
    await context.tracing.stop({ path: path.join(artifactDir, 'trace.zip') }).catch(() => {});
    await context.close().catch(() => {});
  }
  if (browser) await browser.close();
}
