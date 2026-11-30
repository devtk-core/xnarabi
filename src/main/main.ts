import { app, BrowserWindow, ipcMain, Menu, net, session, shell, Tray, WebContentsView, type Rectangle } from 'electron';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isUuid, languageFromLocale, normalizeSettings, partitionFor, safeExternalUrl, safeXUrl, validateAccount, visibleIds, type Account, type Action, type Language, type Layout, type Rect, type Settings, type Snapshot, type ViewStatus } from '../shared/model';
import { materializeDueRules, nextDueScheduledPost, nextRuleOccurrence, normalizeScheduledData, validateScheduledInput, validateScheduledRuleInput, type ScheduledData, type ScheduledPost } from '../shared/scheduled';
import { isTrustedUiUrl, xNavigationDecision } from './security';
import { updateFromRelease, type UpdateCheck } from '../shared/updates';
import { LEGACY_USER_DATA_DIRECTORY } from '../shared/identity';

const dev = !app.isPackaged;
if (process.platform === 'win32') app.setAppUserModelId('local.xmultiworkspace.app');
// The old package name was also Electron's userData folder. Preserve it for both
// installed and portable users before Chromium initializes its persistent sessions.
const legacyUserDataPath = join(app.getPath('appData'), LEGACY_USER_DATA_DIRECTORY);
mkdirSync(legacyUserDataPath, { recursive: true });
app.setPath('userData', legacyUserDataPath);
app.setPath('sessionData', legacyUserDataPath);
// X can initialize WebRTC on normal pages. Chromium's mDNS responder can open
// an inbound port and cause a Windows Firewall prompt on first launch.
// Keep the IP policy restrictive before disabling mDNS IP masking globally.
app.commandLine.appendSwitch('force-webrtc-ip-handling-policy', 'disable_non_proxied_udp');
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns');
let win: BrowserWindow;
let settings: Settings;
let settingsPath: string;
let scheduledPath: string;
let scheduled = normalizeScheduledData(null);
let tray: Tray | undefined;
let quitting = false;
let scheduledTimer: NodeJS.Timeout | undefined;
let processingScheduled = false;
let trustedUiUrl: string;
const views = new Map<string, WebContentsView>();
const suspended = new Set<string>();
const rects = new Map<string, Rectangle>();
const allowedActions: Action[] = ['home','notifications','profile','compose','reload','back','forward','focus'];
const RELEASE_API = 'https://api.github.com/repos/devtk-core/xnarabi/releases/latest';
const RELEASE_PAGE = 'https://github.com/devtk-core/xnarabi/releases/latest';
let saveTimer: NodeJS.Timeout | undefined;

async function checkUpdates(): Promise<UpdateCheck> {
  const currentVersion = app.getVersion();
  try {
    const response = await net.fetch(RELEASE_API, {
      method: 'GET',
      headers: { Accept: 'application/vnd.github+json' },
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) return { status: 'unavailable', currentVersion };
    const size = Number(response.headers.get('content-length'));
    if (Number.isFinite(size) && size > 65536) return { status: 'unavailable', currentVersion };
    const body = await response.text();
    if (body.length > 65536) return { status: 'unavailable', currentVersion };
    return updateFromRelease(JSON.parse(body) as unknown, currentVersion);
  } catch {
    return { status: 'unavailable', currentVersion };
  }
}

function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const tmp = settingsPath + '.tmp';
    writeFileSync(tmp, JSON.stringify(settings, null, 2), 'utf8');
    renameSync(tmp, settingsPath);
  }, 150);
}
function saveNow() {
  clearTimeout(saveTimer);
  const tmp = settingsPath + '.tmp';
  writeFileSync(tmp, JSON.stringify(settings, null, 2), 'utf8');
  renameSync(tmp, settingsPath);
}
function saveScheduled(data: ScheduledData) {
  const tmp = scheduledPath + '.tmp';
  writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  renameSync(tmp, scheduledPath);
  scheduled = data;
  broadcast();
}
function status(id: string): ViewStatus {
  if (suspended.has(id)) return 'suspended';
  if (!views.has(id)) return 'unloaded';
  return visibleIds(settings).includes(id) ? 'visible' : 'hidden';
}
function snapshot(): Snapshot { return { settings, scheduled: scheduled.posts, rules: scheduled.rules, backgroundEnabled: scheduled.backgroundEnabled, statuses: Object.fromEntries(settings.accounts.map(a => [a.id, status(a.id)])) }; }
function broadcast() { if (win && !win.isDestroyed()) win.webContents.send('state', snapshot()); }
function accountFor(id: unknown): Account {
  if (!isUuid(id)) throw new Error('INVALID_ID');
  const account = settings.accounts.find(a => a.id === id);
  if (!account) throw new Error('ACCOUNT_NOT_FOUND');
  return account;
}
function guard(event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) {
  if (!win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame ||
    !isTrustedUiUrl(event.senderFrame.url, trustedUiUrl)) throw new Error('INVALID_SENDER');
}
function cleanupView(id: string) {
  const view = views.get(id);
  if (!view) return;
  if (!view.webContents.isDestroyed()) {
    const url = view.webContents.getURL();
    const account = settings.accounts.find(a => a.id === id);
    if (account && safeXUrl(url)) account.lastUrl = url;
    if (!win.isDestroyed()) win.contentView.removeChildView(view);
    view.webContents.close();
  }
  views.delete(id);
  rects.delete(id);
  save();
}
function createXView(account: Account): WebContentsView {
  const view = new WebContentsView({ webPreferences: { partition: partitionFor(account.id), nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true, javascript: true, webviewTag: false } });
  const wc = view.webContents;
  wc.setZoomFactor(account.zoom);
  // X's feed can initialize WebRTC even though this app does not use peer-to-peer features.
  // Avoid local UDP listeners that can trigger a Windows inbound firewall prompt.
  wc.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
  const ses = wc.session;
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
  wc.setWindowOpenHandler(({ url }) => {
    if (safeXUrl(url)) void wc.loadURL(url);
    else if (safeExternalUrl(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  wc.on('will-frame-navigate', event => {
    const decision = xNavigationDecision(event.url, event.isMainFrame, false);
    if (decision === 'allow') return;
    event.preventDefault();
    if (decision === 'external') void shell.openExternal(event.url);
  });
  wc.on('will-redirect', event => {
    if (xNavigationDecision(event.url, event.isMainFrame, true) !== 'allow') event.preventDefault();
  });
  return view;
}

function createView(account: Account): WebContentsView {
  const view = createXView(account);
  const wc = view.webContents;
  wc.on('did-navigate', (_event, url) => { if (safeXUrl(url)) { account.lastUrl = url; save(); } });
  wc.on('did-navigate-in-page', (_event, url, isMainFrame) => { if (isMainFrame && safeXUrl(url)) { account.lastUrl = url; save(); } });
  wc.on('before-input-event', (event, input) => handleShortcut(event, input));
  wc.on('render-process-gone', () => { cleanupView(account.id); suspended.add(account.id); broadcast(); });
  views.set(account.id, view);
  win.contentView.addChildView(view);
  void wc.loadURL(account.lastUrl && safeXUrl(account.lastUrl) ? account.lastUrl : 'https://x.com/home');
  broadcast();
  return view;
}
// This function is serialized into the isolated temporary X view.
async function submitScheduledText(text: string): Promise<string | undefined> {
  const textareaSelector = '[data-testid="tweetTextarea_0"]';
  const findTextarea = () => document.querySelector<HTMLElement>(textareaSelector);
  const loggedOut = () => /^\/(?:login|i\/flow\/login)(?:\/|$)/.test(location.pathname);
  async function poll<T>(check: () => T | undefined, timeout: number): Promise<T | undefined> {
    const deadline = performance.now() + timeout;
    do {
      if (loggedOut()) return undefined;
      const value = check();
      if (value !== undefined) return value;
      await new Promise(resolve => setTimeout(resolve, 200));
    } while (performance.now() < deadline);
  }

  const input = await poll(() => findTextarea() ?? undefined, 15000);
  if (!input) return loggedOut() ? 'NOT_LOGGED_IN' : 'COMPOSER_TIMEOUT';
  if (input.textContent?.trim()) return 'COMPOSER_NOT_EMPTY';
  const dialog = input.closest('[role="dialog"]');
  input.focus();
  if (!document.execCommand('insertText', false, text) || !input.textContent?.trim()) return 'INSERT_FAILED';

  const button = await poll(() => {
    const candidate = (dialog ?? document).querySelector<HTMLElement>('[data-testid="tweetButton"]');
    if (input.isConnected && input.textContent?.trim() && candidate &&
        !candidate.matches(':disabled') && candidate.getAttribute('aria-disabled') !== 'true') return candidate;
  }, 10000);
  if (!button) return loggedOut() ? 'NOT_LOGGED_IN' : 'POST_BUTTON_TIMEOUT';

  button.click();
  const cleared = await poll(() => {
    const current = dialog ? dialog.querySelector(textareaSelector) : findTextarea();
    if ((dialog && !dialog.isConnected) || !current?.textContent?.trim()) return true;
  }, 15000);
  return cleared ? undefined : loggedOut() ? 'NOT_LOGGED_IN' : 'CONFIRMATION_TIMEOUT';
}

async function postScheduled(account: Account, text: string): Promise<string | undefined> {
  const view = createXView(account);
  const wc = view.webContents;
  let timer: NodeJS.Timeout | undefined;
  let loaded = false;
  try {
    wc.setBackgroundThrottling(false);
    let resetTimeout: (reason: string, delay: number) => void = () => {};
    const timeout = new Promise<string>(resolve => {
      resetTimeout = (reason, delay) => {
        clearTimeout(timer);
        timer = setTimeout(() => resolve(reason), delay);
      };
      resetTimeout('LOAD_TIMEOUT', 30000);
    });
    return await Promise.race([
      (async () => {
        await wc.loadURL('https://x.com/compose/post');
        const { pathname } = new URL(wc.getURL());
        if (/^\/(?:login|i\/flow\/login)(?:\/|$)/.test(pathname)) return 'NOT_LOGGED_IN';
        loaded = true;
        resetTimeout('AUTOMATION_TIMEOUT', 45000);
        return await wc.executeJavaScript(`(${submitScheduledText.toString()})(${JSON.stringify(text)})`) as string | undefined;
      })(),
      timeout
    ]);
  } catch {
    return loaded ? 'AUTOMATION_FAILED' : 'LOAD_FAILED';
  } finally {
    clearTimeout(timer);
    if (!wc.isDestroyed()) wc.close();
  }
}

async function processScheduled() {
  if (processingScheduled || quitting) return;

  processingScheduled = true;
  try {
    const now = Date.now();
    const materialized = materializeDueRules(scheduled, now, randomUUID);
    if (materialized !== scheduled) saveScheduled(materialized);
    const post = nextDueScheduledPost(scheduled.posts, now);
    if (!post) return;
    const replace = (result: ScheduledPost) => saveScheduled({
      ...scheduled, posts: scheduled.posts.map(item => item.id === post.id ? result : item)
    });
    const posting: ScheduledPost = { ...post, status: 'posting', error: undefined };
    replace(posting);
    const account = settings.accounts.find(item => item.id === post.accountId);
    let error: string | undefined;
    if (!account) error = 'ACCOUNT_NOT_FOUND';
    else if (suspended.has(account.id)) error = 'SUSPENDED';
    else {
      try { error = await postScheduled(account, post.text); }
      catch { error = 'AUTOMATION_FAILED'; }
    }
    replace({ ...posting, status: error ? 'failed' : 'done', error });
  } catch (error) {
    console.error('Could not save the scheduled posts queue', error);
  } finally {
    processingScheduled = false;
  }
}
function reconcile() {
  const visible = new Set(visibleIds(settings));
  for (const [id, view] of views) {
    if (!visible.has(id) || suspended.has(id) || !rects.has(id)) {
      win.contentView.removeChildView(view);
      continue;
    }
    win.contentView.addChildView(view);
    view.setBounds(rects.get(id)!);
  }
  for (const id of visible) {
    if (suspended.has(id) || !rects.has(id) || views.has(id)) continue;
    const view = createView(accountFor(id));
    view.setBounds(rects.get(id)!);
  }
  broadcast();
}
function handleShortcut(event: Electron.Event, input: Electron.Input) {
  if (input.type !== 'keyDown') return;
  const key = input.key.toLowerCase();
  if (input.control && !input.alt && !input.meta) {
    if (/^[0-9]$/.test(key)) {
      const index = key === '0' ? 9 : Number(key) - 1;
      const target = [...settings.accounts].sort((a,b) => a.order - b.order)[index];
      if (target) { event.preventDefault(); settings.selectedId = target.id; save(); broadcast(); win.webContents.send('shortcut', `select:${target.id}`); }
    } else if (key === 'r' && !input.shift) {
      event.preventDefault(); const id = settings.selectedId; if (id) void runAction(id, 'reload');
    } else if (key === 'p' && input.shift) {
      event.preventDefault(); const id = settings.selectedId; if (id) void runAction(id, 'compose');
    }
  } else if (key === 'escape') win.webContents.send('shortcut', 'escape');
}
async function runAction(id: string, action: Action) {
  const account = accountFor(id);
  if (!allowedActions.includes(action)) throw new Error('INVALID_ACTION');
  if (suspended.has(id)) throw new Error('SUSPENDED');
  const view = views.get(id);
  if (!view) return;
  const wc = view.webContents;
  if (action === 'reload') wc.reload();
  else if (action === 'back' && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
  else if (action === 'forward' && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
  else if (action === 'focus') wc.focus();
  else {
    const path = action === 'home' ? '/home' : action === 'notifications' ? '/notifications' : action === 'compose' ? '/compose/post' : account.handle ? `/${account.handle}` : '/settings/profile';
    await wc.loadURL(`https://x.com${path}`);
  }
}
function installIpc() {
  ipcMain.handle('snapshot', e => { guard(e); return snapshot(); });
  ipcMain.handle('scheduled:add', (e, input: unknown) => {
    guard(e);
    const valid = validateScheduledInput(input);
    accountFor(valid.accountId);
    saveScheduled({ ...scheduled, posts: [...scheduled.posts, { ...valid, id: randomUUID(), createdAt: Date.now(), status: 'pending' }] });
    return snapshot();
  });
  ipcMain.handle('scheduled:delete', (e, id: unknown) => {
    guard(e);
    if (!isUuid(id) || !scheduled.posts.some(post => post.id === id && post.status === 'pending')) {
      throw new Error('INVALID_SCHEDULED_DELETE');
    }
    saveScheduled({ ...scheduled, posts: scheduled.posts.filter(post => post.id !== id) });
    return snapshot();
  });
  ipcMain.handle('scheduled:rule-add', (e, input: unknown) => {
    guard(e);
    const valid = validateScheduledRuleInput(input);
    accountFor(valid.accountId);
    const now = Date.now();
    const rule = { ...valid, id: randomUUID(), enabled: true, nextIndex: 0,
      nextRunAt: nextRuleOccurrence(valid, now), createdAt: now };
    saveScheduled({ ...scheduled, rules: [...scheduled.rules, rule] });
    return snapshot();
  });
  ipcMain.handle('scheduled:rule-delete', (e, id: unknown) => {
    guard(e);
    if (!isUuid(id) || !scheduled.rules.some(rule => rule.id === id)) throw new Error('INVALID_RULE_ID');
    saveScheduled({ ...scheduled, rules: scheduled.rules.filter(rule => rule.id !== id) });
    return snapshot();
  });
  ipcMain.handle('scheduled:rule-set-enabled', (e, id: unknown, enabled: unknown) => {
    guard(e);
    if (typeof enabled !== 'boolean') throw new Error('INVALID_SETTINGS');
    const rule = scheduled.rules.find(item => item.id === id);
    if (!rule) throw new Error('INVALID_RULE_ID');
    if (enabled && rule.nextIndex >= rule.texts.length) throw new Error('INVALID_RULE_EXHAUSTED');
    if (enabled !== rule.enabled) {
      const nextRunAt = enabled ? nextRuleOccurrence(rule, Date.now()) : null;
      saveScheduled({ ...scheduled, rules: scheduled.rules.map(item => item.id === id ? { ...rule, enabled, nextRunAt } : item) });
    }
    return snapshot();
  });
  ipcMain.handle('scheduled:background-set', (e, enabled: unknown) => {
    guard(e);
    if (typeof enabled !== 'boolean') throw new Error('INVALID_SETTINGS');
    saveScheduled({ ...scheduled, backgroundEnabled: enabled });
    applyBackgroundMode();
    return snapshot();
  });
  ipcMain.handle('updates:check', e => { guard(e); return checkUpdates(); });
  ipcMain.handle('updates:open', async e => { guard(e); await shell.openExternal(RELEASE_PAGE); });
  ipcMain.handle('account:save', (e, input: unknown) => {
    guard(e);
    const valid = validateAccount(input);
    const id = (input as Partial<Account>).id;
    if (id !== undefined) {
      const account = accountFor(id);
      Object.assign(account, valid);
      views.get(id)?.webContents.setZoomFactor(valid.zoom);
    } else {
      if (settings.accounts.length >= 10) throw new Error('ACCOUNT_LIMIT');
      const account: Account = { ...valid, id: randomUUID(), order: settings.accounts.length };
      settings.accounts.push(account);
      settings.selectedId = account.id;
    }
    save(); broadcast(); return snapshot();
  });
  ipcMain.handle('account:delete', async (e, id: unknown, clearSession: unknown) => {
    guard(e); accountFor(id);
    if (typeof clearSession !== 'boolean') throw new Error('INVALID_DELETE');
    cleanupView(id as string);
    if (clearSession) {
      const ses = session.fromPartition(partitionFor(id as string));
      await ses.clearData();
      await ses.clearCache();
      await ses.flushStorageData();
    }
    settings.accounts = settings.accounts.filter(a => a.id !== id).map((a,i) => ({...a, order:i}));
    suspended.delete(id as string);
    if (settings.selectedId === id) settings.selectedId = settings.accounts[0]?.id ?? null;
    saveNow(); reconcile(); return snapshot();
  });
  ipcMain.handle('account:reorder', (e, ids: unknown) => {
    guard(e);
    if (!Array.isArray(ids) || ids.length !== settings.accounts.length || ids.some(id => !isUuid(id)) || new Set(ids).size !== ids.length || ids.some(id => !settings.accounts.some(a => a.id === id))) throw new Error('INVALID_ORDER');
    settings.accounts = ids.map((id, order) => ({ ...accountFor(id), order })); save(); reconcile(); return snapshot();
  });
  ipcMain.handle('select', (e, id: unknown) => { guard(e); accountFor(id); settings.selectedId = id as string; save(); reconcile(); return snapshot(); });
  ipcMain.handle('layout', (e, layout: unknown) => { guard(e); if (!['single','two','four','six','ten','tabs'].includes(layout as string)) throw new Error('INVALID_LAYOUT'); settings.layout = layout as Layout; save(); reconcile(); return snapshot(); });
  ipcMain.handle('language', (e, language: unknown) => { guard(e); if (language !== 'ja' && language !== 'en') throw new Error('INVALID_LANGUAGE'); settings.language = language as Language; updateTrayMenu(); save(); broadcast(); return snapshot(); });
  ipcMain.handle('sidebar', (e, value: unknown) => { guard(e); if (typeof value !== 'boolean') throw new Error('INVALID_SETTINGS'); settings.sidebarCollapsed = value; save(); broadcast(); return snapshot(); });
  ipcMain.on('rects', (e, payload: unknown) => {
    guard(e);
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return;
    rects.clear();
    for (const [id, raw] of Object.entries(payload)) {
      if (!settings.accounts.some(a => a.id === id) || !raw || typeof raw !== 'object') continue;
      const r = raw as Rect;
      if (![r.x,r.y,r.width,r.height].every(n => typeof n === 'number' && Number.isFinite(n)) || r.width < 1 || r.height < 1) continue;
      const bounds = win.getContentBounds();
      if (r.x < 0 || r.y < 0 || r.x + r.width > bounds.width + 2 || r.y + r.height > bounds.height + 2) continue;
      rects.set(id, {x:Math.round(r.x),y:Math.round(r.y),width:Math.round(r.width),height:Math.round(r.height)});
    }
    reconcile();
  });
  ipcMain.handle('action', async (e, id: unknown, action: unknown) => { guard(e); accountFor(id); if (!allowedActions.includes(action as Action)) throw new Error('INVALID_ACTION'); await runAction(id as string, action as Action); });
  ipcMain.handle('suspend', (e, id: unknown) => { guard(e); accountFor(id); cleanupView(id as string); suspended.add(id as string); broadcast(); return snapshot(); });
  ipcMain.handle('resume', (e, id: unknown) => { guard(e); accountFor(id); suspended.delete(id as string); reconcile(); return snapshot(); });
}
function appIcon() {
  return dev ? join(app.getAppPath(), 'build/icon.ico') : join(process.resourcesPath, 'icon.ico');
}

function openWindow() {
  if (!win || win.isDestroyed()) createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function updateTrayMenu() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: settings.language === 'ja' ? '開く' : 'Open', click: openWindow },
    { label: settings.language === 'ja' ? '終了' : 'Quit', click: () => app.quit() }
  ]));
}

function applyBackgroundMode() {
  const { backgroundEnabled } = scheduled;
  if (!backgroundEnabled) {
    tray?.destroy();
    tray = undefined;
  } else if (!tray) {
    try {
      tray = new Tray(appIcon());
      tray.setToolTip('Xnarabi');
      updateTrayMenu();
      tray.on('double-click', openWindow);
    } catch (error) {
      tray?.destroy();
      tray = undefined;
      console.error('Could not create the system tray icon', error);
    }
  }
  if (!dev && (process.platform === 'win32' || process.platform === 'darwin')) {
    try {
      const loginSettings = {
        openAtLogin: backgroundEnabled,
        openAsHidden: backgroundEnabled,
        path: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath,
        args: ['--hidden']
      };
      app.setLoginItemSettings(loginSettings);
    } catch (error) {
      console.error('Could not update login item settings', error);
    }
  }
}

function startHidden() {
  if (!tray || !scheduled.backgroundEnabled) return false;
  if (process.argv.includes('--hidden')) return true;
  if (process.platform !== 'darwin') return false;
  try {
    const login = app.getLoginItemSettings();
    return login.wasOpenedAtLogin || ('wasOpenedAsHidden' in login && login.wasOpenedAsHidden === true);
  } catch { return false; }
}

function createWindow(hidden = false) {
  trustedUiUrl = dev ? 'http://127.0.0.1:5173/' : pathToFileURL(join(__dirname, '../../renderer/index.html')).href;
  win = new BrowserWindow({ ...settings.window, minWidth: 800, minHeight: 560, title: 'Xnarabi', icon: appIcon(), show: !hidden, backgroundColor: '#0a0d14', autoHideMenuBar: true,
    webPreferences: { preload: join(__dirname, '../preload/preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-frame-navigate', event => {
    if (event.isMainFrame && !isTrustedUiUrl(event.url, trustedUiUrl)) event.preventDefault();
  });
  win.webContents.on('will-redirect', event => {
    if (event.isMainFrame && !isTrustedUiUrl(event.url, trustedUiUrl)) event.preventDefault();
  });
  win.webContents.on('before-input-event', (e, input) => handleShortcut(e, input));
  const saveBounds = () => { if (win.isMinimized()) return; settings.window = win.getBounds(); save(); };
  win.on('resize', saveBounds); win.on('move', saveBounds);
  win.on('close', event => {
    if (scheduled.backgroundEnabled && tray && !quitting) {
      event.preventDefault();
      win.hide();
    }
  });
  win.on('closed', () => { for (const id of [...views.keys()]) cleanupView(id); saveNow(); });
  if (dev) void win.loadURL(trustedUiUrl); else void win.loadFile(join(__dirname, '../../renderer/index.html'));
}
// A second launch must not run another scheduler against the same queue file.
const ownsScheduledQueue = app.requestSingleInstanceLock();
if (!ownsScheduledQueue) app.quit();
app.on('second-instance', () => { if (win && !quitting) openWindow(); });
app.whenReady().then(() => {
  if (!ownsScheduledQueue) return;
  settingsPath = join(app.getPath('userData'), 'settings.json');
  const systemLanguage = languageFromLocale(app.getLocale());
  try { settings = normalizeSettings(JSON.parse(readFileSync(settingsPath, 'utf8')), systemLanguage); } catch { settings = normalizeSettings(null, systemLanguage); }
  scheduledPath = join(app.getPath('userData'), 'scheduled-posts.json');
  let legacyScheduled = false;
  try {
    const stored: unknown = JSON.parse(readFileSync(scheduledPath, 'utf8'));
    legacyScheduled = Array.isArray(stored);
    scheduled = normalizeScheduledData(stored);
  }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.error('Could not read the scheduled posts queue', error);
  }
  if (legacyScheduled || scheduled.posts.some(post => post.status === 'posting')) {
    const posts = scheduled.posts.map(post => post.status === 'posting'
      ? { ...post, status: 'failed' as const, error: 'INTERRUPTED' }
      : post);
    const recovered = { ...scheduled, posts };
    try { saveScheduled(recovered); }
    catch (error) {
      scheduled = recovered;
      console.error('Could not migrate or recover the scheduled posts queue', error);
    }
  }
  installIpc();
  applyBackgroundMode();
  createWindow(startHidden());
  void processScheduled();
  scheduledTimer = setInterval(() => void processScheduled(), 20000);
  app.on('activate', () => {
    if (scheduled.backgroundEnabled) openWindow();
    else if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => { quitting = true; clearInterval(scheduledTimer); });
