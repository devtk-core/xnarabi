import type { ScheduledPost } from '../shared/scheduled';
import type { Action, Language, Layout } from '../shared/model';

type Copy = {
  layouts: Record<Layout, string>;
  actions: Record<Action, string>;
  starting: string; collapseSidebar: string; expandSidebar: string; accounts: string;
  addSlot: string; idMissing: string; visible: string; suspended: string; waiting: string;
  shortcutSwitch: string; shortcutReload: string; workspace: string; startByAdding: string;
  restoreSplit: string; emptyTitle: string; emptyDescription: string; maximize: string;
  settings: string; suspendedTitle: string; sessionRetained: string; resume: string;
  editSlot: string; createSlot: string; displayName: string; displayPlaceholder: string;
  xUserId: string; optionalNoAt: string; usernamePlaceholder: string; color: string;
  browserZoom: string; moveUp: string; moveDown: string; suspend: string;
  memoryNote: string; delete: string; cancel: string; save: string; saving: string;
  deleteSlot: (name: string) => string; clearSession: string; suspendSlot: (name: string) => string;
  accountCount: (count: number) => string; languageSwitch: string; genericError: string;
  dragToReorder: string; dragToSwap: string;
  checkUpdates: string; checkingUpdates: string; updateAvailable: (version: string) => string;
  upToDate: (version: string) => string; updateUnavailable: string; openReleasePage: string; dismissUpdate: string;
  scheduled: {
    title: string; account: string; chooseAccount: string; text: string; time: string;
    remaining: (count: number) => string; add: string; empty: string;
    background: string; backgroundHint: string; queues: string; queueName: string;
    startTime: string; endTime: string; bulkHint: string; createQueue: string; enabled: string;
    nextRun: string; queueProgress: (next: number, total: number) => string; deleteQueue: (name: string) => string;
    appMustRun: string; experimental: string; status: Record<ScheduledPost['status'], string>;
  };
  errors: Record<string, string>;
};

export const copy: Record<Language, Copy> = {
  ja: {
    layouts: {single:'1画面',two:'2分割',four:'4分割',six:'6分割',ten:'10分割',tabs:'タブ'},
    actions: {back:'戻る',forward:'進む',home:'ホーム',notifications:'通知',profile:'プロフィール',compose:'投稿',reload:'再読み込み',focus:'フォーカス'},
    starting:'Xnarabi を起動しています…', collapseSidebar:'サイドバーを折りたたむ', expandSidebar:'サイドバーを開く', accounts:'アカウント',
    addSlot:'管理枠を追加', idMissing:'ID未設定', visible:'表示中', suspended:'休止中', waiting:'待機中',
    shortcutSwitch:'Ctrl + 1～0 で切り替え', shortcutReload:'Ctrl + R で再読み込み', workspace:'ワークスペース', startByAdding:'管理枠を追加して開始',
    restoreSplit:'分割に戻る', emptyTitle:'アカウント管理枠を作成', emptyDescription:'管理枠ごとに独立したXのブラウザセッションを開きます。ログインはXの公式画面から行ってください。', maximize:'拡大表示',
    settings:'設定', suspendedTitle:'休止中', sessionRetained:'セッションは保持されています', resume:'復帰する',
    editSlot:'管理枠の設定', createSlot:'管理枠を追加', displayName:'表示名', displayPlaceholder:'例: 仕事用', xUserId:'XユーザーID', optionalNoAt:'任意・@なし', usernamePlaceholder:'username', color:'識別色',
    browserZoom:'ブラウザのズーム', moveUp:'↑ 前へ', moveDown:'↓ 後ろへ', suspend:'休止',
    memoryNote:'メモリの目安: X画面1枠あたり約100～200MB。8枠同時表示時はアプリ全体で約1.4GBでした。表示内容や動画で変動します。',
    delete:'削除', cancel:'キャンセル', save:'保存', saving:'保存中…',
    deleteSlot:name=>`「${name}」を管理枠から削除しますか？`,
    clearSession:'この管理枠のCookie・ローカルストレージなどのセッションデータも削除しますか？\n「キャンセル」を選ぶとデータを残して管理枠だけ削除します。',
    suspendSlot:name=>`「${name}」を休止しますか？編集中の投稿は失われる場合があります。`,
    accountCount:count=>`${count} アカウント`, languageSwitch:'Englishに切り替え', genericError:'操作に失敗しました。もう一度お試しください。', dragToReorder:'ドラッグして並べ替え', dragToSwap:'ここをドラッグして画面を入れ替え',
    checkUpdates:'更新を確認', checkingUpdates:'確認中…',
    updateAvailable:version=>`新しいバージョン ${version} を利用できます。`,
    upToDate:version=>`最新版です（${version}）。`,
    updateUnavailable:'更新情報を取得できませんでした。リポジトリが非公開の場合は、GitHubにログインして確認してください。',
    openReleasePage:'GitHub Releasesを開く', dismissUpdate:'閉じる',
    scheduled: {
      title:'予約投稿', account:'アカウント', chooseAccount:'アカウントを選択', text:'本文', time:'投稿日時（端末の現地時刻）',
      remaining:count=>count < 0 ? `${-count}文字超過` : `残り${count}文字`, add:'予約する', empty:'予約投稿はありません',
      background:'バックグラウンド実行',
      backgroundHint:'ウィンドウを閉じてもアプリはトレイに残ります。Windowsではログイン時に自動起動を登録します。',
      queues:'定期キュー', queueName:'キュー名', startTime:'開始時刻（現地時刻）', endTime:'終了時刻（現地時刻）',
      bulkHint:'投稿ごとに空行で区切ります。1件の本文内では1回の改行を使えます。',
      createQueue:'キューを作成', enabled:'有効', nextRun:'次回',
      queueProgress:(next,total)=>`予約済み ${next}/${total}`, deleteQueue:name=>`「${name}」を削除しますか？`,
      appMustRun:'電源オフやスリープ中に時刻を過ぎた予約は、アプリが次に動作するときに処理されます。', experimental:'実験的機能です。',
      status:{pending:'予約中', posting:'投稿中', done:'完了', failed:'失敗'}
    },
    errors: {INVALID_RULE_NAME:'キュー名を入力してください',INVALID_RULE_WINDOW:'同じ日の開始時刻と、それより後の終了時刻を指定してください',INVALID_RULE_LIMIT:'1つのキューには最大200件まで登録できます',INVALID_RULE_TEXT:'各投稿の本文は1～280文字で入力してください',INVALID_RULE_ID:'キューが見つかりません',INVALID_RULE_EXHAUSTED:'このキューに残りの投稿はありません',INVALID_POST_TEXT:'本文は1～280文字で入力してください',INVALID_SCHEDULED_TIME:'有効な投稿日時を指定してください',INVALID_SCHEDULED_DELETE:'予約中の投稿のみ削除できます',INVALID_SETTINGS:'設定が不正です',INVALID_ID:'アカウントIDが不正です',ACCOUNT_NOT_FOUND:'アカウントが見つかりません',INVALID_SENDER:'IPCの送信元が不正です',INVALID_ACTION:'操作が不正です',SUSPENDED:'休止中の画面を復帰してください',ACCOUNT_LIMIT:'管理枠は最大10個です',INVALID_DELETE:'削除指定が不正です',INVALID_ORDER:'並び順が不正です',INVALID_LAYOUT:'表示形式が不正です',INVALID_NAME:'表示名は1～60文字で入力してください',INVALID_HANDLE:'ユーザーIDは英数字と_の15文字以内で入力してください',INVALID_COLOR:'識別色が不正です',INVALID_ZOOM:'ズームは50～200%にしてください',INVALID_LANGUAGE:'言語設定が不正です'}
  },
  en: {
    layouts: {single:'Single',two:'2 panes',four:'4 panes',six:'6 panes',ten:'10 panes',tabs:'Tabs'},
    actions: {back:'Back',forward:'Forward',home:'Home',notifications:'Notifications',profile:'Profile',compose:'Compose',reload:'Reload',focus:'Focus'},
    starting:'Starting Xnarabi…', collapseSidebar:'Collapse sidebar', expandSidebar:'Expand sidebar', accounts:'Accounts',
    addSlot:'Add workspace', idMissing:'No handle', visible:'Visible', suspended:'Suspended', waiting:'Idle',
    shortcutSwitch:'Ctrl + 1–0 to switch', shortcutReload:'Ctrl + R to reload', workspace:'Workspace', startByAdding:'Add a workspace to begin',
    restoreSplit:'Restore layout', emptyTitle:'Create an account workspace', emptyDescription:'Each workspace opens X in its own browser session. Sign in manually on the official X website.', maximize:'Maximize',
    settings:'Settings', suspendedTitle:'Suspended', sessionRetained:'Your session is retained', resume:'Resume',
    editSlot:'Workspace settings', createSlot:'Add workspace', displayName:'Display name', displayPlaceholder:'e.g. Work', xUserId:'X handle', optionalNoAt:'Optional, without @', usernamePlaceholder:'username', color:'Color',
    browserZoom:'Browser zoom', moveUp:'↑ Move up', moveDown:'↓ Move down', suspend:'Suspend',
    memoryNote:'Memory estimate: about 100–200 MB per X view. Eight visible views used about 1.4 GB for the whole app in one test. Usage varies with content and video.',
    delete:'Delete', cancel:'Cancel', save:'Save', saving:'Saving…',
    deleteSlot:name=>`Remove “${name}” from the app?`,
    clearSession:'Also delete this workspace’s cookies and local storage?\nChoose Cancel to remove only the workspace and keep its session data.',
    suspendSlot:name=>`Suspend “${name}”? Any post you are editing may be lost.`,
    accountCount:count=>`${count} ${count===1?'account':'accounts'}`, languageSwitch:'Switch to Japanese', genericError:'The action failed. Please try again.', dragToReorder:'Drag to reorder', dragToSwap:'Drag here to swap screens',
    checkUpdates:'Check for updates', checkingUpdates:'Checking…',
    updateAvailable:version=>`Version ${version} is available.`,
    upToDate:version=>`You're up to date (${version}).`,
    updateUnavailable:'Could not check for updates. If the repository is private, sign in to GitHub to check.',
    openReleasePage:'Open GitHub Releases', dismissUpdate:'Dismiss',
    scheduled: {
      title:'Scheduled posts', account:'Account', chooseAccount:'Choose an account', text:'Post text', time:'Post time (local time)',
      remaining:count=>count < 0 ? `${-count} characters over the limit` : `${count} characters left`, add:'Schedule', empty:'No scheduled posts',
      background:'Run in background',
      backgroundHint:'Closing the window keeps the app running in the tray. On Windows, this registers the app to start at login.',
      queues:'Recurring queues', queueName:'Queue name', startTime:'Start time (local)', endTime:'End time (local)',
      bulkHint:'Separate posts with a blank line. Use single line breaks within a post.',
      createQueue:'Create queue', enabled:'Enabled', nextRun:'Next run',
      queueProgress:(next,total)=>`Scheduled ${next}/${total}`, deleteQueue:name=>`Delete “${name}”?`,
      appMustRun:'Posts due while the PC is off or asleep are processed when the app next runs.', experimental:'This is an experimental feature.',
      status:{pending:'Scheduled', posting:'Posting', done:'Completed', failed:'Failed'}
    },
    errors: {INVALID_RULE_NAME:'Enter a queue name',INVALID_RULE_WINDOW:'Choose a start time and a later end time on the same day',INVALID_RULE_LIMIT:'A queue can contain up to 200 posts',INVALID_RULE_TEXT:'Enter 1–280 characters per post',INVALID_RULE_ID:'Queue not found',INVALID_RULE_EXHAUSTED:'This queue has no remaining posts',INVALID_POST_TEXT:'Enter 1–280 characters',INVALID_SCHEDULED_TIME:'Enter a valid post time',INVALID_SCHEDULED_DELETE:'Only pending posts can be deleted',INVALID_SETTINGS:'Invalid settings',INVALID_ID:'Invalid account ID',ACCOUNT_NOT_FOUND:'Account not found',INVALID_SENDER:'Invalid IPC sender',INVALID_ACTION:'Invalid action',SUSPENDED:'Resume this workspace first',ACCOUNT_LIMIT:'You can add up to 10 workspaces',INVALID_DELETE:'Invalid deletion option',INVALID_ORDER:'Invalid account order',INVALID_LAYOUT:'Invalid layout',INVALID_NAME:'Enter a display name of 1–60 characters',INVALID_HANDLE:'The X handle must be up to 15 letters, numbers, or underscores',INVALID_COLOR:'Invalid color',INVALID_ZOOM:'Zoom must be between 50% and 200%',INVALID_LANGUAGE:'Invalid language'}
  }
};

export function errorText(error: unknown, language: Language): string {
  const message = error instanceof Error ? error.message : String(error);
  const code = /\b(INVALID_[A-Z_]+|ACCOUNT_NOT_FOUND|ACCOUNT_LIMIT|SUSPENDED)\b/.exec(message)?.[1];
  return code ? copy[language].errors[code] ?? copy[language].genericError : copy[language].genericError;
}
