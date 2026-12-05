import type {
  AchievementSource,
  AchievementTier,
  GameStatus,
  SidebarCollection,
  SortOption,
} from './games-logic.ts';

export type AppLocale = 'en' | 'ja' | 'pt-BR';

export interface LocaleDescriptor {
  code: AppLocale;
  nativeName: string;
  englishName: string;
  bcp47: string;
  shortCode: string;
}

export const DEFAULT_LOCALE: AppLocale = 'en';

/**
 * Extensible locale registry. Additional languages can be added here and in
 * TRANSLATIONS without modifying any UI component.
 */
export const SUPPORTED_LOCALES: readonly LocaleDescriptor[] = [
  {
    code: 'en',
    nativeName: 'English',
    englishName: 'English',
    bcp47: 'en-US',
    shortCode: 'EN',
  },
  {
    code: 'ja',
    nativeName: '日本語',
    englishName: 'Japanese',
    bcp47: 'ja-JP',
    shortCode: 'JA',
  },
  {
    code: 'pt-BR',
    nativeName: 'Português (Brasil)',
    englishName: 'Portuguese (Brazil)',
    bcp47: 'pt-BR',
    shortCode: 'PT',
  },
] as const;

export function resolveLocale(candidate: string | null | undefined): AppLocale {
  if (!candidate || typeof candidate !== 'string') return DEFAULT_LOCALE;
  const trimmed = candidate.trim().toLowerCase();
  if (trimmed === 'en' || trimmed.startsWith('en-')) return 'en';
  if (trimmed === 'ja' || trimmed.startsWith('ja-')) return 'ja';
  if (trimmed === 'pt' || trimmed.startsWith('pt-')) return 'pt-BR';
  return DEFAULT_LOCALE;
}

export function getLocaleDescriptor(locale: AppLocale): LocaleDescriptor {
  return (
    SUPPORTED_LOCALES.find((item) => item.code === locale) ??
    SUPPORTED_LOCALES[0]
  );
}

export interface TranslationDictionary {
  // Collections & Sidebar
  sidebar: {
    navLabel: string;
    librarySection: string;
    statusSection: string;
    collapseSidebar: string;
    expandSidebar: string;
    importExport: string;
    lightMode: string;
    darkMode: string;
    gamesUnitSingular: string;
    gamesUnitPlural: string;
    hoursShort: string;
    openCollection: string;
    addNewGame: string;
    newGameInCollection: string;
    optionsFor: string;
  };
  collections: Record<SidebarCollection, string>;
  statuses: Record<GameStatus, { label: string; shortLabel: string }>;
  genres: Record<string, string>;
  sort: Record<SortOption, string>;

  // Toolbar & Preferences
  toolbar: {
    viewModeGroup: string;
    gridView: string;
    listView: string;
    searchPlaceholder: string;
    searchAria: string;
    clearSearch: string;
    newGame: string;
    newGameShort: string;
    accountMenu: string;
    accountOf: string;
    localDemoMode: string;
    localDemoHint: string;
    preferencesSection: string;
    language: string;
    reduceTransparency: string;
    checkForUpdates: string;
    updateAvailableBadge: string;
    signInGoogle: string;
    signOut: string;
    backToLibrary: string;
    edit: string;
    moreGameOptions: string;
    editDetails: string;
    removeFromFavorites: string;
    addToFavorites: string;
    deleteGame: string;
  };

  // Main Library & Filters
  library: {
    filterPlatform: string;
    filterGenre: string;
    sortGames: string;
    platformPlaceholder: string;
    genrePlaceholder: string;
    clearFilters: string;
    loadingAria: string;
    emptyTitle: string;
    emptyFilteredDescription: string;
    emptyDefaultDescription: string;
    addGame: string;
    gamesListAria: string;
    tableTitle: string;
    tablePlatform: string;
    tableStatus: string;
    tableTime: string;
    tableRating: string;
    tableActions: string;
    closeNotice: string;
    deleteDialogTitle: string;
    deleteDialogDescription: string;
    cancel: string;
    deleteConfirm: string;
    contextAddNew: string;
    contextViewMode: string;
    contextSortBy: string;
    contextImportExport: string;
    contextSwitchThemeLight: string;
    contextSwitchThemeDark: string;
    contextClearFilters: string;
  };

  // Game Card / Row Actions
  gameActions: {
    openDetailsOf: string;
    viewGame: string;
    moreActionsFor: string;
    favoriteGame: string;
    unfavoriteGame: string;
    changeStatus: string;
    rating: string;
    removeRating: string;
    addOneHour: string;
    copyTitle: string;
    starsSingular: string;
    starsPlural: string;
  };

  // Game Detail View
  detail: {
    libraryStatus: string;
    gameStatusAria: string;
    yourRating: string;
    ratingGroupAria: string;
    rateWith: string;
    playtimeHours: string;
    decreaseHour: string;
    increaseHour: string;
    playDiaryTitle: string;
    recordSingular: string;
    recordPlural: string;
    diaryPlaceholder: string;
    diaryInputAria: string;
    sessionDurationAria: string;
    hoursAddedHint: string;
    logSession: string;
    noSessionsYet: string;
    defaultSessionNote: string;
    removeSessionAria: string;
    sessionOptionsAria: string;
    copyEntry: string;
    removeEntry: string;
    personalNotesTitle: string;
    notesSaved: string;
    saving: string;
    saveNotes: string;
    notesTextareaAria: string;
    notesPlaceholder: string;
    officialGalleryTitle: string;
    enlargeShot: string;
    copyShotLink: string;
    closeLightbox: string;
    prevShot: string;
    nextShot: string;
    ofWord: string;
    personalGoalsTitle: string;
    addGoalPlaceholder: string;
    addGoalAria: string;
    saveGoalAria: string;
    completeGoal: string;
    uncheckGoal: string;
    reopenGoal: string;
    copyGoal: string;
    removeGoal: string;
    goalOptionsAria: string;
    informationTitle: string;
    developer: string;
    publisher: string;
    release: string;
    platform: string;
    genre: string;
    modes: string;
    achievementsLabel: string;
    onSteam: string;
    updated: string;
    viewOnSteam: string;
    coverOptionsAria: string;
  };

  // Achievements Section (external platform imports only)
  achievements: {
    sectionTitle: string;
    importedFrom: string;
    unlockedCount: string;
    showAll: string;
    showLess: string;
    rareLabel: string;
    tiers: Record<AchievementTier, string>;
    sources: Record<AchievementSource, string>;
  };

  // Recharts Platform Playtime Bar Chart
  platformChart: {
    sectionTitle: string;
    subtitle: string;
    totalAcrossLibrary: string;
    currentPlatformBadge: string;
    hoursLabel: string;
    gamesInPlatform: string;
    emptyState: string;
  };

  // Mobile Tab Bar & Window Titlebar
  mobile: {
    tabLibrary: string;
    tabPlaying: string;
    tabFavorites: string;
    tabCompleted: string;
    tabWishlist: string;
  };
  titlebar: {
    windowTitlebarAria: string;
    closeWindow: string;
    minimizeWindow: string;
    maximizeWindow: string;
    downloadingPercent: string;
    updateVersionPill: string;
  };

  // Update Dialog
  updater: {
    titleChecking: string;
    titleAvailable: string;
    titleDownloading: string;
    titleReady: string;
    titleUpToDate: string;
    titleError: string;
    currentVersion: string;
    publishedOn: string;
    whatsNew: string;
    notNow: string;
    updateAndRestart: string;
    restarting: string;
    close: string;
    tryAgain: string;
    upToDateMessage: string;
    checkingMessage: string;
  };
}

export const TRANSLATIONS: Record<AppLocale, TranslationDictionary> = {
  en: {
    sidebar: {
      navLabel: 'Library navigation',
      librarySection: 'Library',
      statusSection: 'Status',
      collapseSidebar: 'Collapse sidebar',
      expandSidebar: 'Expand sidebar',
      importExport: 'Import / Export',
      lightMode: 'Light Mode',
      darkMode: 'Dark Mode',
      gamesUnitSingular: 'game',
      gamesUnitPlural: 'games',
      hoursShort: 'h',
      openCollection: 'Open “{label}”',
      addNewGame: 'Add new game',
      newGameInCollection: 'New game in “{label}”',
      optionsFor: 'Options for {label}',
    },
    collections: {
      all: 'All Games',
      favorites: 'Favorites',
      playing: 'Playing',
      completed: 'Completed',
      wishlist: 'Want to Play',
      paused: 'Paused',
      dropped: 'Dropped',
    },
    statuses: {
      playing: { label: 'Playing', shortLabel: 'Playing' },
      completed: { label: 'Completed', shortLabel: 'Completed' },
      wishlist: { label: 'Want to Play', shortLabel: 'Backlog' },
      paused: { label: 'Paused', shortLabel: 'Paused' },
      dropped: { label: 'Dropped', shortLabel: 'Dropped' },
    },
    genres: {
      RPG: 'RPG',
      Ação: 'Action',
      Aventura: 'Adventure',
      Indie: 'Indie',
      Roguelike: 'Roguelike',
      Estratégia: 'Strategy',
      Plataforma: 'Platformer',
      Mistério: 'Mystery',
    },
    sort: {
      updated: 'Recently Updated',
      title: 'Title (A–Z)',
      rating: 'Highest Rated',
      hours: 'Most Played',
      year: 'Release Year',
    },
    toolbar: {
      viewModeGroup: 'View mode',
      gridView: 'Grid view',
      listView: 'List view',
      searchPlaceholder: 'Search games, studios, or notes',
      searchAria: 'Search library',
      clearSearch: 'Clear search',
      newGame: 'New Game',
      newGameShort: 'New',
      accountMenu: 'Account & Preferences menu',
      accountOf: 'Account of {name}',
      localDemoMode: 'Local Demo Mode',
      localDemoHint: 'Sign in with Google to sync your library',
      preferencesSection: 'Preferences',
      language: 'Language',
      reduceTransparency: 'Reduce transparency',
      checkForUpdates: 'Check for Updates…',
      updateAvailableBadge: 'New',
      signInGoogle: 'Sign in with Google',
      signOut: 'Sign out',
      backToLibrary: 'Library',
      edit: 'Edit',
      moreGameOptions: 'More game options',
      editDetails: 'Edit details',
      removeFromFavorites: 'Remove from favorites',
      addToFavorites: 'Add to favorites',
      deleteGame: 'Delete game',
    },
    library: {
      filterPlatform: 'Filter by platform',
      filterGenre: 'Filter by genre',
      sortGames: 'Sort games',
      platformPlaceholder: 'Platform',
      genrePlaceholder: 'Genre',
      clearFilters: 'Clear',
      loadingAria: 'Loading library',
      emptyTitle: 'No games found',
      emptyFilteredDescription: 'No titles match your current filters or search query.',
      emptyDefaultDescription: 'Add your first title to start organizing your personal collection.',
      addGame: 'Add Game',
      gamesListAria: 'Games list',
      tableTitle: 'Title',
      tablePlatform: 'Platform',
      tableStatus: 'Status',
      tableTime: 'Playtime',
      tableRating: 'Rating',
      tableActions: 'Actions',
      closeNotice: 'Dismiss notice',
      deleteDialogTitle: 'Remove from library?',
      deleteDialogDescription:
        '“{title}” and its personal notes will be permanently deleted from your collection.',
      cancel: 'Cancel',
      deleteConfirm: 'Delete',
      contextAddNew: 'New game',
      contextViewMode: 'View mode',
      contextSortBy: 'Sort by',
      contextImportExport: 'Import / Export…',
      contextSwitchThemeLight: 'Switch to Light Mode',
      contextSwitchThemeDark: 'Switch to Dark Mode',
      contextClearFilters: 'Clear active filters',
    },
    gameActions: {
      openDetailsOf: 'Open details for {title}',
      viewGame: 'View {title}',
      moreActionsFor: 'More actions for {title}',
      favoriteGame: 'Favorite {title}',
      unfavoriteGame: 'Remove {title} from favorites',
      changeStatus: 'Change status',
      rating: 'Rating',
      removeRating: 'Remove rating',
      addOneHour: 'Log +1 hour',
      copyTitle: 'Copy title',
      starsSingular: 'star',
      starsPlural: 'stars',
    },
    detail: {
      libraryStatus: 'Library status',
      gameStatusAria: 'Game status',
      yourRating: 'Your rating',
      ratingGroupAria: 'Rating from 1 to 5 stars',
      rateWith: 'Rate {count} {unit}',
      playtimeHours: 'Playtime (hours)',
      decreaseHour: 'Decrease by one hour',
      increaseHour: 'Add one hour',
      playDiaryTitle: 'Play Diary',
      recordSingular: 'entry',
      recordPlural: 'entries',
      diaryPlaceholder: 'Log a memory, defeated boss, or session progress...',
      diaryInputAria: 'Log a new session',
      sessionDurationAria: 'Session duration in hours',
      hoursAddedHint: 'h added to total playtime',
      logSession: 'Log',
      noSessionsYet: 'No sessions logged yet. Keep memorable moments from your playthrough here.',
      defaultSessionNote: 'Session logged in library.',
      removeSessionAria: 'Remove session entry',
      sessionOptionsAria: 'Session entry options',
      copyEntry: 'Copy entry',
      removeEntry: 'Remove entry',
      personalNotesTitle: 'Personal Notes',
      notesSaved: 'Notes saved',
      saving: 'Saving...',
      saveNotes: 'Save notes',
      notesTextareaAria: 'Personal notes about the game',
      notesPlaceholder: 'Record impressions, builds, secrets found, or reminders for when you return...',
      officialGalleryTitle: 'Official Gallery',
      enlargeShot: 'Enlarge screenshot',
      copyShotLink: 'Copy screenshot link',
      closeLightbox: 'Close viewer',
      prevShot: 'Previous screenshot',
      nextShot: 'Next screenshot',
      ofWord: 'of',
      personalGoalsTitle: 'Personal Goals',
      addGoalPlaceholder: 'Add a personal goal...',
      addGoalAria: 'Add personal goal',
      saveGoalAria: 'Save goal',
      completeGoal: 'Complete goal',
      uncheckGoal: 'Uncheck goal',
      reopenGoal: 'Reopen goal',
      copyGoal: 'Copy goal',
      removeGoal: 'Remove goal',
      goalOptionsAria: 'Goal options',
      informationTitle: 'Information',
      developer: 'Developer',
      publisher: 'Publisher',
      release: 'Release',
      platform: 'Platform',
      genre: 'Genre',
      modes: 'Modes',
      achievementsLabel: 'Achievements',
      onSteam: 'on Steam',
      updated: 'Updated',
      viewOnSteam: 'View official Steam page',
      coverOptionsAria: 'Cover options for {title}',
    },
    achievements: {
      sectionTitle: 'Achievements & Trophies',
      importedFrom: 'Imported from {source}',
      unlockedCount: '{count} unlocked',
      showAll: 'Show all ({count})',
      showLess: 'Show less',
      rareLabel: '{percent}% of players',
      tiers: {
        platinum: 'Platinum',
        gold: 'Gold',
        silver: 'Silver',
        bronze: 'Bronze',
        standard: 'Unlocked',
      },
      sources: {
        steam: 'Steam',
        psn: 'PlayStation Network',
        xbox: 'Xbox Live',
        gog: 'GOG Galaxy',
        retroachievements: 'RetroAchievements',
        playnite: 'Playnite',
      },
    },
    platformChart: {
      sectionTitle: 'Playtime by Platform',
      subtitle: 'Total library hours compared across your platforms',
      totalAcrossLibrary: '{hours}h total',
      currentPlatformBadge: 'This game’s platform',
      hoursLabel: 'hours played',
      gamesInPlatform: '{count} {unit}',
      emptyState: 'Log playtime on your games to compare hours across platforms.',
    },
    mobile: {
      tabLibrary: 'Library',
      tabPlaying: 'Playing',
      tabFavorites: 'Favorites',
      tabCompleted: 'Completed',
      tabWishlist: 'Backlog',
    },
    titlebar: {
      windowTitlebarAria: 'Window titlebar',
      closeWindow: 'Close window',
      minimizeWindow: 'Minimize window',
      maximizeWindow: 'Maximize or restore window',
      downloadingPercent: 'Downloading {percent}%',
      updateVersionPill: 'Update v{version}',
    },
    updater: {
      titleChecking: 'Checking for updates…',
      titleAvailable: 'REPLAY {version} is available',
      titleDownloading: 'Downloading REPLAY {version}…',
      titleReady: 'Ready to restart',
      titleUpToDate: 'REPLAY is up to date',
      titleError: 'Couldn’t check for updates',
      currentVersion: 'You are on version {version}',
      publishedOn: 'Published on {date}',
      whatsNew: 'What’s new in this version',
      notNow: 'Not Now',
      updateAndRestart: 'Update & Restart',
      restarting: 'Restarting…',
      close: 'Close',
      tryAgain: 'Try Again',
      upToDateMessage: 'You already have the latest version installed.',
      checkingMessage: 'Checking GitHub Releases for a newer signed build…',
    },
  },

  ja: {
    sidebar: {
      navLabel: 'ライブラリナビゲーション',
      librarySection: 'ライブラリ',
      statusSection: 'ステータス',
      collapseSidebar: 'サイドバーを閉じる',
      expandSidebar: 'サイドバーを開く',
      importExport: 'インポート / エクスポート',
      lightMode: 'ライトモード',
      darkMode: 'ダークモード',
      gamesUnitSingular: '本',
      gamesUnitPlural: '本',
      hoursShort: '時間',
      openCollection: '「{label}」を開く',
      addNewGame: '新しいゲームを追加',
      newGameInCollection: '「{label}」にゲームを追加',
      optionsFor: '{label}のオプション',
    },
    collections: {
      all: 'すべてのゲーム',
      favorites: 'お気に入り',
      playing: 'プレイ中',
      completed: 'クリア済み',
      wishlist: '遊びたい',
      paused: '一時中断',
      dropped: '中断済み',
    },
    statuses: {
      playing: { label: 'プレイ中', shortLabel: 'プレイ中' },
      completed: { label: 'クリア済み', shortLabel: 'クリア済み' },
      wishlist: { label: '遊びたい', shortLabel: '積みゲー' },
      paused: { label: '一時中断', shortLabel: '中断中' },
      dropped: { label: '中断済み', shortLabel: '断念' },
    },
    genres: {
      RPG: 'RPG',
      Ação: 'アクション',
      Aventura: 'アドベンチャー',
      Indie: 'インディー',
      Roguelike: 'ローグライク',
      Estratégia: 'ストラテジー',
      Plataforma: 'アクション・プラットフォーマー',
      Mistério: 'ミステリー',
    },
    sort: {
      updated: '最近の更新順',
      title: 'タイトル順 (A–Z)',
      rating: '評価の高い順',
      hours: 'プレイ時間順',
      year: '発売年順',
    },
    toolbar: {
      viewModeGroup: '表示形式',
      gridView: 'グリッド表示',
      listView: 'リスト表示',
      searchPlaceholder: 'タイトル、開発元、メモを検索',
      searchAria: 'ライブラリを検索',
      clearSearch: '検索をクリア',
      newGame: 'ゲームを追加',
      newGameShort: '追加',
      accountMenu: 'アカウントと設定メニュー',
      accountOf: '{name}のアカウント',
      localDemoMode: 'ローカルデモモード',
      localDemoHint: 'Googleでサインインしてライブラリを同期',
      preferencesSection: '環境設定',
      language: '言語',
      reduceTransparency: '透明度を下げる',
      checkForUpdates: 'アップデートを確認…',
      updateAvailableBadge: '新着',
      signInGoogle: 'Googleでサインイン',
      signOut: 'サインアウト',
      backToLibrary: 'ライブラリ',
      edit: '編集',
      moreGameOptions: 'その他のゲームオプション',
      editDetails: '詳細を編集',
      removeFromFavorites: 'お気に入りから削除',
      addToFavorites: 'お気に入りに追加',
      deleteGame: 'ゲームを削除',
    },
    library: {
      filterPlatform: 'プラットフォームで絞り込み',
      filterGenre: 'ジャンルで絞り込み',
      sortGames: '並び替え',
      platformPlaceholder: 'プラットフォーム',
      genrePlaceholder: 'ジャンル',
      clearFilters: 'クリア',
      loadingAria: 'ライブラリを読み込み中',
      emptyTitle: 'ゲームが見つかりません',
      emptyFilteredDescription: '現在のフィルターまたは検索条件に一致するタイトルがありません。',
      emptyDefaultDescription: '最初のタイトルを追加して、自分だけのコレクションを始めましょう。',
      addGame: 'ゲームを追加',
      gamesListAria: 'ゲーム一覧',
      tableTitle: 'タイトル',
      tablePlatform: 'プラットフォーム',
      tableStatus: 'ステータス',
      tableTime: 'プレイ時間',
      tableRating: '評価',
      tableActions: '操作',
      closeNotice: '通知を閉じる',
      deleteDialogTitle: 'ライブラリから削除しますか？',
      deleteDialogDescription:
        '「{title}」と保存されたメモがコレクションから完全に削除されます。',
      cancel: 'キャンセル',
      deleteConfirm: '削除',
      contextAddNew: '新しいゲーム',
      contextViewMode: '表示形式',
      contextSortBy: '並び替え',
      contextImportExport: 'インポート / エクスポート…',
      contextSwitchThemeLight: 'ライトモードに切替',
      contextSwitchThemeDark: 'ダークモードに切替',
      contextClearFilters: 'フィルターを解除',
    },
    gameActions: {
      openDetailsOf: '{title}の詳細を開く',
      viewGame: '{title}を表示',
      moreActionsFor: '{title}のその他の操作',
      favoriteGame: '{title}をお気に入りに追加',
      unfavoriteGame: '{title}をお気に入りから削除',
      changeStatus: 'ステータスを変更',
      rating: '評価',
      removeRating: '評価を解除',
      addOneHour: '+1時間を記録',
      copyTitle: 'タイトルをコピー',
      starsSingular: 'つ星',
      starsPlural: 'つ星',
    },
    detail: {
      libraryStatus: 'プレイ状況',
      gameStatusAria: 'ゲームのステータス',
      yourRating: 'マイ評価',
      ratingGroupAria: '1から5の星評価',
      rateWith: '{count}{unit}で評価',
      playtimeHours: 'プレイ時間（時間）',
      decreaseHour: '1時間減らす',
      increaseHour: '1時間増やす',
      playDiaryTitle: 'プレイ日記',
      recordSingular: '件',
      recordPlural: '件',
      diaryPlaceholder: '印象に残ったシーンや撃破したボス、進行メモを記録...',
      diaryInputAria: '新しいセッションを記録',
      sessionDurationAria: 'セッション時間（時間）',
      hoursAddedHint: '時間を合計に加算',
      logSession: '記録',
      noSessionsYet: 'まだ記録がありません。冒険のハイライトを残しておきましょう。',
      defaultSessionNote: 'プレイセッションを記録しました。',
      removeSessionAria: '記録を削除',
      sessionOptionsAria: '記録のオプション',
      copyEntry: '記録をコピー',
      removeEntry: '記録を削除',
      personalNotesTitle: 'パーソナルメモ',
      notesSaved: '保存しました',
      saving: '保存中...',
      saveNotes: 'メモを保存',
      notesTextareaAria: 'ゲームに関するメモ',
      notesPlaceholder: '感想、ビルド構成、見つけた隠し要素、次回再開時のメモなどを記録...',
      officialGalleryTitle: '公式ギャラリー',
      enlargeShot: '画像を拡大',
      copyShotLink: '画像リンクをコピー',
      closeLightbox: '閉じる',
      prevShot: '前の画像',
      nextShot: '次の画像',
      ofWord: '/',
      personalGoalsTitle: 'プレイ目標',
      addGoalPlaceholder: '目標を追加...',
      addGoalAria: '目標を追加',
      saveGoalAria: '目標を保存',
      completeGoal: '目標を完了',
      uncheckGoal: '目標を未完了に戻す',
      reopenGoal: '目標を再開',
      copyGoal: '目標をコピー',
      removeGoal: '目標を削除',
      goalOptionsAria: '目標のオプション',
      informationTitle: '基本情報',
      developer: '開発元',
      publisher: '販売元',
      release: '発売時期',
      platform: 'プラットフォーム',
      genre: 'ジャンル',
      modes: '対応モード',
      achievementsLabel: '実績',
      onSteam: '件 (Steam)',
      updated: '更新日',
      viewOnSteam: 'Steam公式ページを開く',
      coverOptionsAria: '{title}のカバーオプション',
    },
    achievements: {
      sectionTitle: '実績・トロフィー',
      importedFrom: '{source}からインポート',
      unlockedCount: '{count}件獲得済み',
      showAll: 'すべて表示 ({count})',
      showLess: '折りたたむ',
      rareLabel: '獲得率 {percent}%',
      tiers: {
        platinum: 'プラチナ',
        gold: 'ゴールド',
        silver: 'シルバー',
        bronze: 'ブロンズ',
        standard: '解除済み',
      },
      sources: {
        steam: 'Steam',
        psn: 'PlayStation Network',
        xbox: 'Xbox Live',
        gog: 'GOG Galaxy',
        retroachievements: 'RetroAchievements',
        playnite: 'Playnite',
      },
    },
    platformChart: {
      sectionTitle: 'プラットフォーム別のプレイ時間',
      subtitle: 'ライブラリ全体のプレイ時間をプラットフォームごとに比較',
      totalAcrossLibrary: '合計 {hours}時間',
      currentPlatformBadge: 'このゲームのプラットフォーム',
      hoursLabel: '時間プレイ',
      gamesInPlatform: '{count}{unit}',
      emptyState: 'プレイ時間を記録するとプラットフォーム別の比較グラフが表示されます。',
    },
    mobile: {
      tabLibrary: 'ライブラリ',
      tabPlaying: 'プレイ中',
      tabFavorites: 'お気に入り',
      tabCompleted: 'クリア済み',
      tabWishlist: '遊びたい',
    },
    titlebar: {
      windowTitlebarAria: 'ウィンドウタイトルバー',
      closeWindow: 'ウィンドウを閉じる',
      minimizeWindow: 'ウィンドウを最小化',
      maximizeWindow: 'ウィンドウを最大化または復元',
      downloadingPercent: 'ダウンロード中 {percent}%',
      updateVersionPill: 'アップデート v{version}',
    },
    updater: {
      titleChecking: 'アップデートを確認中…',
      titleAvailable: 'REPLAY {version} が利用可能です',
      titleDownloading: 'REPLAY {version} をダウンロード中…',
      titleReady: '再起動の準備ができました',
      titleUpToDate: 'REPLAY は最新です',
      titleError: 'アップデートを確認できませんでした',
      currentVersion: '現在のバージョン: {version}',
      publishedOn: '公開日: {date}',
      whatsNew: 'このバージョンの新機能',
      notNow: '後で',
      updateAndRestart: 'アップデートして再起動',
      restarting: '再起動中…',
      close: '閉じる',
      tryAgain: '再試行',
      upToDateMessage: 'すでに最新バージョンがインストールされています。',
      checkingMessage: 'GitHub Releases で署名済みビルドを確認しています…',
    },
  },

  'pt-BR': {
    sidebar: {
      navLabel: 'Navegação da biblioteca',
      librarySection: 'Biblioteca',
      statusSection: 'Status',
      collapseSidebar: 'Recolher barra lateral',
      expandSidebar: 'Expandir barra lateral',
      importExport: 'Importar / Exportar',
      lightMode: 'Modo claro',
      darkMode: 'Modo escuro',
      gamesUnitSingular: 'jogo',
      gamesUnitPlural: 'jogos',
      hoursShort: 'h',
      openCollection: 'Abrir “{label}”',
      addNewGame: 'Adicionar novo jogo',
      newGameInCollection: 'Novo jogo em “{label}”',
      optionsFor: 'Opções de {label}',
    },
    collections: {
      all: 'Todos os jogos',
      favorites: 'Favoritos',
      playing: 'Jogando',
      completed: 'Zerado',
      wishlist: 'Quero jogar',
      paused: 'Pausado',
      dropped: 'Abandonado',
    },
    statuses: {
      playing: { label: 'Jogando', shortLabel: 'Jogando' },
      completed: { label: 'Zerado', shortLabel: 'Zerado' },
      wishlist: { label: 'Quero jogar', shortLabel: 'Na fila' },
      paused: { label: 'Pausado', shortLabel: 'Pausado' },
      dropped: { label: 'Abandonado', shortLabel: 'Abandonado' },
    },
    genres: {
      RPG: 'RPG',
      Ação: 'Ação',
      Aventura: 'Aventura',
      Indie: 'Indie',
      Roguelike: 'Roguelike',
      Estratégia: 'Estratégia',
      Plataforma: 'Plataforma',
      Mistério: 'Mistério',
    },
    sort: {
      updated: 'Recentes',
      title: 'Título (A–Z)',
      rating: 'Melhor avaliação',
      hours: 'Mais horas jogadas',
      year: 'Ano de lançamento',
    },
    toolbar: {
      viewModeGroup: 'Modo de exibição',
      gridView: 'Visualização em grade',
      listView: 'Visualização em lista',
      searchPlaceholder: 'Buscar jogos, estúdios ou notas',
      searchAria: 'Buscar na biblioteca',
      clearSearch: 'Limpar busca',
      newGame: 'Novo jogo',
      newGameShort: 'Novo',
      accountMenu: 'Menu da conta e preferências',
      accountOf: 'Conta de {name}',
      localDemoMode: 'Modo demonstração local',
      localDemoHint: 'Entre com Google para sincronizar sua biblioteca',
      preferencesSection: 'Preferências',
      language: 'Idioma',
      reduceTransparency: 'Reduzir transparência',
      checkForUpdates: 'Buscar atualizações…',
      updateAvailableBadge: 'Nova',
      signInGoogle: 'Entrar com Google',
      signOut: 'Sair da conta',
      backToLibrary: 'Biblioteca',
      edit: 'Editar',
      moreGameOptions: 'Mais opções do jogo',
      editDetails: 'Editar detalhes',
      removeFromFavorites: 'Remover dos favoritos',
      addToFavorites: 'Marcar como favorito',
      deleteGame: 'Excluir jogo',
    },
    library: {
      filterPlatform: 'Filtrar por plataforma',
      filterGenre: 'Filtrar por gênero',
      sortGames: 'Ordenar jogos',
      platformPlaceholder: 'Plataforma',
      genrePlaceholder: 'Gênero',
      clearFilters: 'Limpar',
      loadingAria: 'Carregando biblioteca',
      emptyTitle: 'Nenhum jogo encontrado',
      emptyFilteredDescription: 'Nenhum título corresponde aos filtros ou busca atual.',
      emptyDefaultDescription: 'Adicione seu primeiro título para começar a organizar sua coleção pessoal.',
      addGame: 'Adicionar jogo',
      gamesListAria: 'Lista de jogos',
      tableTitle: 'Título',
      tablePlatform: 'Plataforma',
      tableStatus: 'Status',
      tableTime: 'Tempo',
      tableRating: 'Nota',
      tableActions: 'Ações',
      closeNotice: 'Fechar aviso',
      deleteDialogTitle: 'Remover da biblioteca?',
      deleteDialogDescription:
        '“{title}” e suas anotações pessoais serão removidos permanentemente da sua coleção.',
      cancel: 'Cancelar',
      deleteConfirm: 'Excluir',
      contextAddNew: 'Novo jogo',
      contextViewMode: 'Modo de exibição',
      contextSortBy: 'Ordenar por',
      contextImportExport: 'Importar / Exportar…',
      contextSwitchThemeLight: 'Alternar para Modo claro',
      contextSwitchThemeDark: 'Alternar para Modo escuro',
      contextClearFilters: 'Limpar filtros ativos',
    },
    gameActions: {
      openDetailsOf: 'Abrir detalhes de {title}',
      viewGame: 'Ver {title}',
      moreActionsFor: 'Mais ações para {title}',
      favoriteGame: 'Favoritar {title}',
      unfavoriteGame: 'Remover {title} dos favoritos',
      changeStatus: 'Alterar status',
      rating: 'Avaliação',
      removeRating: 'Remover avaliação',
      addOneHour: 'Registrar +1 hora',
      copyTitle: 'Copiar título',
      starsSingular: 'estrela',
      starsPlural: 'estrelas',
    },
    detail: {
      libraryStatus: 'Status na biblioteca',
      gameStatusAria: 'Status do jogo',
      yourRating: 'Sua avaliação',
      ratingGroupAria: 'Avaliação de 1 a 5 estrelas',
      rateWith: 'Avaliar com {count} {unit}',
      playtimeHours: 'Tempo jogado (horas)',
      decreaseHour: 'Diminuir uma hora',
      increaseHour: 'Adicionar uma hora',
      playDiaryTitle: 'Diário de sessões',
      recordSingular: 'registro',
      recordPlural: 'registros',
      diaryPlaceholder: 'Registre uma memória, chefe derrotado ou progresso da sessão...',
      diaryInputAria: 'Registrar nova sessão',
      sessionDurationAria: 'Duração da sessão em horas',
      hoursAddedHint: 'h somadas ao tempo total',
      logSession: 'Registrar',
      noSessionsYet: 'Nenhuma sessão registrada ainda. Guarde aqui momentos marcantes da sua jornada.',
      defaultSessionNote: 'Sessão registrada na biblioteca.',
      removeSessionAria: 'Remover registro de sessão',
      sessionOptionsAria: 'Opções do registro de sessão',
      copyEntry: 'Copiar registro',
      removeEntry: 'Remover registro',
      personalNotesTitle: 'Notas pessoais',
      notesSaved: 'Notas salvas',
      saving: 'Salvando...',
      saveNotes: 'Salvar notas',
      notesTextareaAria: 'Notas pessoais sobre o jogo',
      notesPlaceholder: 'Registre impressões, builds, segredos encontrados ou lembretes para quando voltar a jogar...',
      officialGalleryTitle: 'Galeria oficial',
      enlargeShot: 'Ampliar captura',
      copyShotLink: 'Copiar link da captura',
      closeLightbox: 'Fechar visualização',
      prevShot: 'Captura anterior',
      nextShot: 'Próxima captura',
      ofWord: 'de',
      personalGoalsTitle: 'Objetivos pessoais',
      addGoalPlaceholder: 'Adicionar objetivo pessoal...',
      addGoalAria: 'Adicionar objetivo pessoal',
      saveGoalAria: 'Salvar objetivo',
      completeGoal: 'Concluir objetivo',
      uncheckGoal: 'Desmarcar objetivo',
      reopenGoal: 'Reabrir objetivo',
      copyGoal: 'Copiar objetivo',
      removeGoal: 'Remover objetivo',
      goalOptionsAria: 'Opções do objetivo',
      informationTitle: 'Informações',
      developer: 'Estúdio',
      publisher: 'Publicadora',
      release: 'Lançamento',
      platform: 'Plataforma',
      genre: 'Gênero',
      modes: 'Modos',
      achievementsLabel: 'Conquistas',
      onSteam: 'na Steam',
      updated: 'Atualizado',
      viewOnSteam: 'Ver página oficial na Steam',
      coverOptionsAria: 'Opções da capa de {title}',
    },
    achievements: {
      sectionTitle: 'Conquistas e Troféus',
      importedFrom: 'Importado da {source}',
      unlockedCount: '{count} desbloqueadas',
      showAll: 'Ver todas ({count})',
      showLess: 'Mostrar menos',
      rareLabel: '{percent}% dos jogadores',
      tiers: {
        platinum: 'Platina',
        gold: 'Ouro',
        silver: 'Prata',
        bronze: 'Bronze',
        standard: 'Obtida',
      },
      sources: {
        steam: 'Steam',
        psn: 'PlayStation Network',
        xbox: 'Xbox Live',
        gog: 'GOG Galaxy',
        retroachievements: 'RetroAchievements',
        playnite: 'Playnite',
      },
    },
    platformChart: {
      sectionTitle: 'Tempo jogado por plataforma',
      subtitle: 'Total de horas da sua biblioteca distribuído por plataforma',
      totalAcrossLibrary: '{hours}h no total',
      currentPlatformBadge: 'Plataforma deste jogo',
      hoursLabel: 'horas jogadas',
      gamesInPlatform: '{count} {unit}',
      emptyState: 'Registre horas nos seus jogos para comparar o tempo por plataforma.',
    },
    mobile: {
      tabLibrary: 'Biblioteca',
      tabPlaying: 'Jogando',
      tabFavorites: 'Favoritos',
      tabCompleted: 'Zerado',
      tabWishlist: 'Na fila',
    },
    titlebar: {
      windowTitlebarAria: 'Barra de título da janela',
      closeWindow: 'Fechar janela',
      minimizeWindow: 'Minimizar janela',
      maximizeWindow: 'Maximizar ou restaurar janela',
      downloadingPercent: 'Baixando {percent}%',
      updateVersionPill: 'Atualização v{version}',
    },
    updater: {
      titleChecking: 'Buscando atualizações…',
      titleAvailable: 'REPLAY {version} disponível',
      titleDownloading: 'Baixando REPLAY {version}…',
      titleReady: 'Pronto para reiniciar',
      titleUpToDate: 'REPLAY está atualizado',
      titleError: 'Não foi possível verificar atualizações',
      currentVersion: 'Você está na versão {version}',
      publishedOn: 'Publicada em {date}',
      whatsNew: 'Novidades desta versão',
      notNow: 'Agora não',
      updateAndRestart: 'Atualizar e reiniciar',
      restarting: 'Reiniciando…',
      close: 'Fechar',
      tryAgain: 'Tentar novamente',
      upToDateMessage: 'Você já está usando a versão mais recente instalada.',
      checkingMessage: 'Verificando lançamentos assinados no GitHub Releases…',
    },
  },
};

export function interpolate(
  template: string,
  params: Record<string, string | number>
): string {
  return template.replace(/\{(\w+)\}/g, (_match, key: string) =>
    key in params ? String(params[key]) : `{${key}}`
  );
}

export function translateGenre(genre: string, locale: AppLocale): string {
  return TRANSLATIONS[locale].genres[genre] ?? genre;
}

export function formatLocalizedDate(
  iso: string | undefined,
  locale: AppLocale,
  style: 'short' | 'long' = 'short'
): string {
  if (!iso) return '';
  try {
    const bcp47 = getLocaleDescriptor(locale).bcp47;
    return new Intl.DateTimeFormat(
      bcp47,
      style === 'long'
        ? { day: 'numeric', month: 'long', year: 'numeric' }
        : { day: '2-digit', month: 'short', year: 'numeric' }
    ).format(new Date(iso));
  } catch {
    return '';
  }
}
