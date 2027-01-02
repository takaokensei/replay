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
  animeCollections: Record<SidebarCollection, string>;
  statuses: Record<GameStatus, { label: string; shortLabel: string }>;
  animeStatuses: Record<GameStatus, { label: string; shortLabel: string }>;
  genres: Record<string, string>;
  sort: Record<SortOption, string>;
  animeSort: Record<SortOption, string>;
  media: {
    switcherAria: string;
    games: string;
    anime: string;
    animeUnitSingular: string;
    animeUnitPlural: string;
    episodesShort: string;
    episodesProgress: string;
    episodeCountLabel: string;
    decreaseEpisode: string;
    increaseEpisode: string;
    addOneEpisode: string;
    newAnime: string;
    addAnime: string;
    addNewAnime: string;
    newAnimeInCollection: string;
    searchAnimePlaceholder: string;
    emptyAnimeTitle: string;
    emptyAnimeDescription: string;
    animeListAria: string;
    studioLabel: string;
    serviceLabel: string;
    filterService: string;
    sortAnime: string;
    tableEpisodes: string;
    contextAddNewAnime: string;
    deleteAnime: string;
    moreAnimeOptions: string;
    animeStatusAria: string;
    animeNotesTextareaAria: string;
    viewOnMal: string;
  };
  profile: {
    viewProfile: string;
    drawerTitle: string;
    drawerAria: string;
    closeProfile: string;
    localCollector: string;
    syncedAccount: string;
    overviewSection: string;
    gamesStat: string;
    animeStat: string;
    hoursLogged: string;
    episodesWatched: string;
    completedLabel: string;
    favoritesLabel: string;
    averageRating: string;
    trophiesUnlocked: string;
    highlightsSection: string;
    topPlatform: string;
    topGenre: string;
    recentFavorites: string;
    noFavoritesYet: string;
    quickActionsSection: string;
  };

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
    showingCount: string;
    loadMore: string;
    skipToContent: string;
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
    animeDiaryPlaceholder: string;
    diaryInputAria: string;
    sessionDurationAria: string;
    hoursAddedHint: string;
    logSession: string;
    noSessionsYet: string;
    animeNoSessionsYet: string;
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
    animeNotesPlaceholder: string;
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
    animeSectionTitle: string;
    subtitle: string;
    animeSubtitle: string;
    totalAcrossLibrary: string;
    currentPlatformBadge: string;
    animeCurrentBadge: string;
    hoursLabel: string;
    animeHoursLabel: string;
    gamesInPlatform: string;
    emptyState: string;
    animeEmptyState: string;
  };

  // Anime Detail Insights (Episode Progress, Per-Anime Runtime & Main Cast)
  animeInsights: {
    progressTitle: string;
    progressSummary: string;
    completedSummary: string;
    watchedOnlySummary: string;
    episodeGridHint: string;
    episodeTrackAria: string;
    episodeTileAria: string;
    nextUpEpisode: string;
    markNextEpisode: string;
    markAllComplete: string;
    ongoingHint: string;
    watchedTimeLabel: string;
    remainingTimeLabel: string;
    runtimeLabel: string;
    doneValue: string;
    allEpisodesWatched: string;
    totalUnknown: string;
    episodesCountCaption: string;
    remainingEpisodesCaption: string;
    perEpisodeCaption: string;
    castTitle: string;
    castHint: string;
    viewCharacterAria: string;
    roleMain: string;
    roleSupporting: string;
    characterAlsoKnownAs: string;
    characterBioTitle: string;
    characterNoBio: string;
    characterShowSpoilers: string;
    characterHideSpoilers: string;
    characterSpoilerNotice: string;
    characterAgeLabel: string;
    characterGenderLabel: string;
    characterBirthdayLabel: string;
    characterBloodTypeLabel: string;
    characterFavouritesLabel: string;
    characterVoiceActorTitle: string;
    characterJapaneseVoice: string;
    characterViewOnAniList: string;
    characterPrev: string;
    characterNext: string;
    characterZoomPortraitAria: string;
    characterClosePortraitAria: string;
    nativeTitleLabel: string;
    seasonLabel: string;
    formatLabel: string;
    sourceLabel: string;
    durationLabel: string;
    seasons: Record<'WINTER' | 'SPRING' | 'SUMMER' | 'FALL', string>;
    formats: Record<'TV' | 'TV_SHORT' | 'MOVIE' | 'OVA' | 'ONA' | 'SPECIAL', string>;
    sources: Record<'MANGA' | 'LIGHT_NOVEL' | 'ORIGINAL' | 'VISUAL_NOVEL' | 'VIDEO_GAME' | 'NOVEL', string>;
  };

  // Google Drive Watch Integration (Anime)
  driveWatch: {
    watchButton: string;
    watchEpisodeButton: string;
    linkedToDriveCaption: string;
    modalTitle: string;
    pickerSubtitle: string;
    playerSubtitle: string;
    connectHeading: string;
    connectDescription: string;
    signInWithGoogle: string;
    readOnlyNotice: string;
    readOnlyShort: string;
    connectCancelled: string;
    connectError: string;
    sessionExpired: string;
    loadError: string;
    searchPlaceholder: string;
    searchButton: string;
    allDrive: string;
    myDrive: string;
    searchingDrive: string;
    emptyResults: string;
    emptyResultsHint: string;
    folderLabel: string;
    videoLabel: string;
    linkFolder: string;
    watchNow: string;
    loadingEpisodes: string;
    noVideosInFolder: string;
    noVideosInFolderHint: string;
    episodesInFolder: string;
    markEpisodeWatched: string;
    openInDrive: string;
    changeSource: string;
    unlinkSource: string;
    backToPlayer: string;
    refreshFolder: string;
    orDivider: string;
    openLocalVideo: string;
    openLocalVideoHint: string;
    localSourceLabel: string;
  };

  // Integrated Cinema Streaming Player OSD (Apple TV+ / Netflix style)
  cinemaPlayer: {
    closePlayer: string;
    play: string;
    pause: string;
    rewind10: string;
    forward10: string;
    skipIntro: string;
    mute: string;
    unmute: string;
    volumeAria: string;
    timelineAria: string;
    playbackSpeed: string;
    speedOptionNormal: string;
    episodesButton: string;
    episodesDrawerTitle: string;
    nextEpisode: string;
    upNextLabel: string;
    upNextCountdown: string;
    playNextNow: string;
    cancelAutoPlay: string;
    enterFullscreen: string;
    exitFullscreen: string;
    pictureInPicture: string;
    directStreamBadge: string;
    transcodeBadge: string;
    cloudPlayerBadge: string;
    switchToCloudPlayer: string;
    switchToDirectPlayer: string;
    transcodingHint: string;
    streamFallbackHint: string;
    buffering: string;
    markedWatched: string;
    shortcutsCaption: string;
    localModeBadge: string;
    rewindSeconds: string;
    forwardSeconds: string;
    settingsButton: string;
    settingsTitle: string;
    settingsBack: string;
    autoplayNext: string;
    audioTrack: string;
    audioDefault: string;
    audioUnavailable: string;
    subtitles: string;
    subtitlesOff: string;
    subtitlesUnavailable: string;
    loadSubtitleFile: string;
    subtitleLoaded: string;
    subtitleSize: string;
    subtitleSizeSmall: string;
    subtitleSizeMedium: string;
    subtitleSizeLarge: string;
    seekInterval: string;
    streamMode: string;
    resumedFrom: string;
    restartEpisode: string;
    on: string;
    off: string;
    bitmapSubtitleNote: string;
    subtitleStyle: string;
    subtitleStyleShadow: string;
    subtitleStyleGlass: string;
    subtitleStyleHighContrast: string;
    subtitleOffset: string;
    subtitleOffsetReset: string;
    fitOriginal: string;
    fitFill: string;
    shortcutsTitle: string;
    shortcutsHintHoldSpeed: string;
    holdSpeedActive: string;
    remainingTimeLeft: string;
    playbackErrorTitle: string;
    playbackErrorSubtitle: string;
    retryPlayback: string;
    tryLiveTranscode: string;
  };

  // Mobile Tab Bar & Window Titlebar
  mobile: {
    tabLibrary: string;
    tabPlaying: string;
    tabFavorites: string;
    tabCompleted: string;
    tabWishlist: string;
  };
  animeMobile: {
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
    settings: string;
    channel: string;
    stable: string;
    preview: string;
    automatic: string;
    background: string;
    last: string;
    never: string;
    check: string;
    details: string;
    download: string;
    onExit: string;
    busy: string;
    unsupported: string;
    signature: string;
    disk: string;
    manifest: string;
    network: string;
    installFailed: string;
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

  // Add / Edit Game & Anime Dialog
  gameForm: {
    titleEditAnime: string;
    titleEditGame: string;
    titleAddAnime: string;
    titleAddGame: string;
    descEdit: string;
    descSearchAnime: string;
    descSearchGame: string;
    descDetails: string;
    modeTablistAria: string;
    tabSearchCover: string;
    tabSearchAnime: string;
    tabSearchSteam: string;
    tabDetailsEdit: string;
    tabDetailsNew: string;
    searchAnimePlaceholder: string;
    searchGamePlaceholder: string;
    searchAnimeAria: string;
    searchGameAria: string;
    clearSearchAria: string;
    resultsAnimeAria: string;
    resultsSteamAria: string;
    officialSteamCover: string;
    chooseAction: string;
    emptyAnimeCatalog: string;
    emptySteamCatalog: string;
    catalogUnavailable: string;
    catalogSearchError: string;
    addManuallyPrompt: string;
    autoFillTitle: string;
    autoFillAnimeHint: string;
    autoFillGameHint: string;
    filledFromSteam: string;
    filledFromMal: string;
    changeSelection: string;
    newGameFallback: string;
    newAnimeFallback: string;
    titleLabelGame: string;
    titleLabelAnime: string;
    titlePlaceholderGame: string;
    titlePlaceholderAnime: string;
    developerLabelGame: string;
    developerLabelAnime: string;
    developerPlaceholderGame: string;
    developerPlaceholderAnime: string;
    inYourLibrary: string;
    statusLabel: string;
    platformLabelGame: string;
    platformLabelAnime: string;
    genreLabel: string;
    starsAria: string;
    favoriteLabel: string;
    moreDetailsTitle: string;
    moreDetailsFilled: string;
    moreDetailsOptional: string;
    releaseYearLabel: string;
    episodesWatchedLabel: string;
    totalEpisodesLabel: string;
    hoursPlayedLabel: string;
    coverUrlLabel: string;
    chooseCoverAria: string;
    summaryLabel: string;
    summaryPlaceholderGame: string;
    summaryPlaceholderAnime: string;
    notesLabel: string;
    notesPlaceholder: string;
    cancel: string;
    backToDetails: string;
    fillManually: string;
    saving: string;
    saveChanges: string;
    addGameAction: string;
    addAnimeAction: string;
    saveErrorFallback: string;
  };

  // Import & Export Dialog
  importExport: {
    dialogTitle: string;
    dialogDescription: string;
    transferModeAria: string;
    tabImport: string;
    tabExport: string;
    sourceFile: string;
    sourceEditor: string;
    sourceSteam: string;
    sourceMal: string;
    sourceAniList: string;
    unitGameSingular: string;
    unitGamePlural: string;
    unitAnimeSingular: string;
    unitAnimePlural: string;
    unitTitleSingular: string;
    unitTitlePlural: string;
    fileDropTitle: string;
    fileDropSubtitle: string;
    orEditInApp: string;
    fileTooLarge: string;
    fileReadError: string;
    editorFormatAria: string;
    loadLibrary: string;
    sampleTemplate: string;
    formatJson: string;
    copyTextAria: string;
    clearEditorAria: string;
    editorTextareaAria: string;
    editorPlaceholder: string;
    editorFormatJsonError: string;
    editorParseError: string;
    editorInvalidFormat: string;
    editorAutoReady: string;
    editorLinesShort: string;
    newCountLabel: string;
    existingCountLabel: string;
    updateDuplicatesInline: string;
    previewButton: string;
    saving: string;
    importAndSave: string;
    steamLabel: string;
    steamPlaceholder: string;
    steamHint: string;
    steamFetchError: string;
    steamProfileLabel: string;
    steamGenericError: string;
    anilistLabel: string;
    malLabel: string;
    anilistPlaceholder: string;
    malPlaceholder: string;
    anilistHint: string;
    malHint: string;
    animeFetchError: string;
    animeGenericError: string;
    animePreviewLabel: string;
    searchButton: string;
    previewSummary: string;
    additionalItems: string;
    updateDuplicatesPreview: string;
    metricEpisodes: string;
    metricHours: string;
    cancel: string;
    importingCount: string;
    importCount: string;
    importedSingular: string;
    importedPlural: string;
    updatedSingular: string;
    updatedPlural: string;
    joinAnd: string;
    importSuccess: string;
    allAlreadyInLibrary: string;
    importFailed: string;
    exportJsonTitle: string;
    exportJsonDesc: string;
    downloadJson: string;
    openInEditor: string;
    exportCsvTitle: string;
    exportCsvDesc: string;
    downloadCsv: string;
    apiEndpointTitle: string;
    copied: string;
    copyUrl: string;
    apiSignedInHint: string;
    apiSignedOutHint: string;
  };
  batch: {
    barAria: string;
    selectButton: string;
    cancelSelect: string;
    selectedCount: string;
    selectAll: string;
    status: string;
    favorite: string;
    addToList: string;
    delete: string;
    done: string;
    newListAction: string;
    updatedStatus: string;
    updatedFavorites: string;
    addedToList: string;
    deletedItems: string;
  };
  customLists: {
    sectionTitle: string;
    newListAria: string;
    placeholder: string;
    create: string;
    rename: string;
    deleteList: string;
    addToListSub: string;
    emptyHint: string;
    listEmptyTitle: string;
    listEmptyDescription: string;
    createdToast: string;
    removedToast: string;
    addTitlesButton: string;
    pickerTitle: string;
    pickerSubtitle: string;
    pickerSearchPlaceholder: string;
    pickerAllFilter: string;
    pickerInListFilter: string;
    pickerCount: string;
    pickerDone: string;
    pickerEmptyLibrary: string;
  };
  activeFilters: {
    clearAll: string;
    searchLabel: string;
    listLabel: string;
    removeFilter: string;
  };
  quickSync: {
    buttonLabel: string;
    syncing: string;
    title: string;
    subtitle: string;
    providerLabel: string;
    usernamePlaceholder: string;
    syncNow: string;
    upToDate: string;
    summaryToast: string;
    errorToast: string;
    malConnectButton: string;
    malConnecting: string;
    malConnectedAs: string;
    malDisconnect: string;
    malSyncOAuthButton: string;
    malOAuthDescription: string;
    malSetupHint: string;
    malPopupBlocked: string;
    malDatesSyncedToast: string;
  };
  annualGoals: {
    title: string;
    editGoal: string;
    saveGoal: string;
    animeGoalLabel: string;
    gamesGoalLabel: string;
    completedOf: string;
    monthlyTimeline: string;
    noCompletionsYet: string;
    undatedNotice: string;
    connectMalForDates: string;
    syncMalDatesNow: string;
    yearLabel: string;
  };
  pwa: {
    installApp: string;
    installHintIosTitle: string;
    installHintIosStep1: string;
    installHintIosStep2: string;
    installGotIt: string;
    offlineBadge: string;
    offlineDescription: string;
  };
  pgSync: {
    ariaLabel: string;
    title: string;
    syncedBadge: string;
    localBadge: string;
    syncingBadge: string;
    offlineBadge: string;
    queuedBadge: string;
    errorBadge: string;
    syncedDescription: string;
    localDescription: string;
    syncingDescription: string;
    offlineDescription: string;
    offlineWithQueueDescription: string;
    queuedDescription: string;
    errorDescription: string;
    pendingChangesLabel: string;
    lastSyncedLabel: string;
    neverSynced: string;
    syncNowButton: string;
    retrySyncButton: string;
    signInToSyncButton: string;
    clearQueueButton: string;
  };
}


import { EN_TRANSLATIONS } from './locales/en.ts';

const LOADED_DICTIONARIES: Partial<Record<AppLocale, TranslationDictionary>> = {
  en: EN_TRANSLATIONS,
};

const INFLIGHT_LOADERS: Partial<Record<AppLocale, Promise<TranslationDictionary>>> = {};

export function getLoadedLocaleDictionary(locale: AppLocale): TranslationDictionary {
  return LOADED_DICTIONARIES[locale] ?? EN_TRANSLATIONS;
}

export function isLocaleDictionaryLoaded(locale: AppLocale): boolean {
  return Boolean(LOADED_DICTIONARIES[locale]);
}

export async function loadLocaleDictionary(locale: AppLocale): Promise<TranslationDictionary> {
  const existing = LOADED_DICTIONARIES[locale];
  if (existing) return existing;

  const inflight = INFLIGHT_LOADERS[locale];
  if (inflight) return inflight;

  const loader = (async () => {
    if (locale === 'ja') {
      const mod = await import('./locales/ja.ts');
      LOADED_DICTIONARIES.ja = mod.JA_TRANSLATIONS;
      return mod.JA_TRANSLATIONS;
    }
    if (locale === 'pt-BR') {
      const mod = await import('./locales/pt-BR.ts');
      LOADED_DICTIONARIES['pt-BR'] = mod.PT_BR_TRANSLATIONS;
      return mod.PT_BR_TRANSLATIONS;
    }
    return EN_TRANSLATIONS;
  })();

  INFLIGHT_LOADERS[locale] = loader;
  try {
    return await loader;
  } finally {
    delete INFLIGHT_LOADERS[locale];
  }
}

export function interpolate(
  template: string,
  params: Record<string, string | number>
): string {
  return template.replace(/\{(\w+)\}/g, (_match, key: string) =>
    key in params ? String(params[key]) : `{${key}}`
  );
}

const LOCALE_GENRES: Record<AppLocale, Record<string, string>> = {
  en: {
    RPG: 'RPG',
    Ação: 'Action',
    Aventura: 'Adventure',
    Indie: 'Indie',
    Roguelike: 'Roguelike',
    Estratégia: 'Strategy',
    Plataforma: 'Platformer',
    Mistério: 'Mystery',
    Fantasia: 'Fantasy',
    'Ficção Científica': 'Sci-Fi',
    Drama: 'Drama',
    'Slice of Life': 'Slice of Life',
    Comédia: 'Comedy',
  },
  ja: {
    RPG: 'RPG',
    Ação: 'アクション',
    Aventura: 'アドベンチャー',
    Indie: 'インディー',
    Roguelike: 'ローグライク',
    Estratégia: 'ストラテジー',
    Plataforma: 'アクション・プラットフォーマー',
    Mistério: 'ミステリー',
    Fantasia: 'ファンタジー',
    'Ficção Científica': 'SF',
    Drama: 'ドラマ',
    'Slice of Life': '日常',
    Comédia: 'コメディ',
  },
  'pt-BR': {
    RPG: 'RPG',
    Ação: 'Ação',
    Aventura: 'Aventura',
    Indie: 'Indie',
    Roguelike: 'Roguelike',
    Estratégia: 'Estratégia',
    Plataforma: 'Plataforma',
    Mistério: 'Mistério',
    Fantasia: 'Fantasia',
    'Ficção Científica': 'Ficção Científica',
    Drama: 'Drama',
    'Slice of Life': 'Slice of Life',
    Comédia: 'Comédia',
  },
};

const ENGLISH_GENRE_FALLBACK: Record<string, Record<AppLocale, string>> = {
  Action: { 'pt-BR': 'Ação', en: 'Action', ja: 'アクション' },
  Adventure: { 'pt-BR': 'Aventura', en: 'Adventure', ja: 'アドベンチャー' },
  Comedy: { 'pt-BR': 'Comédia', en: 'Comedy', ja: 'コメディ' },
  Drama: { 'pt-BR': 'Drama', en: 'Drama', ja: 'ドラマ' },
  Fantasy: { 'pt-BR': 'Fantasia', en: 'Fantasy', ja: 'ファンタジー' },
  Horror: { 'pt-BR': 'Terror', en: 'Horror', ja: 'ホラー' },
  'Mahou Shoujo': { 'pt-BR': 'Garota Mágica', en: 'Mahou Shoujo', ja: '魔法少女' },
  Mecha: { 'pt-BR': 'Mecha', en: 'Mecha', ja: 'メカ' },
  Music: { 'pt-BR': 'Música', en: 'Music', ja: '音楽' },
  Mystery: { 'pt-BR': 'Mistério', en: 'Mystery', ja: 'ミステリー' },
  Psychological: { 'pt-BR': 'Psicológico', en: 'Psychological', ja: '心理' },
  Romance: { 'pt-BR': 'Romance', en: 'Romance', ja: 'ロマンス' },
  'Sci-Fi': { 'pt-BR': 'Ficção Científica', en: 'Sci-Fi', ja: 'SF' },
  'Slice of Life': { 'pt-BR': 'Slice of Life', en: 'Slice of Life', ja: '日常' },
  Sports: { 'pt-BR': 'Esportes', en: 'Sports', ja: 'スポーツ' },
  Supernatural: { 'pt-BR': 'Sobrenatural', en: 'Supernatural', ja: '超常現象' },
  Thriller: { 'pt-BR': 'Suspense', en: 'Thriller', ja: 'サスペンス' },
};

export function translateGenre(genre: string, locale: AppLocale): string {
  return (
    LOADED_DICTIONARIES[locale]?.genres[genre] ??
    LOCALE_GENRES[locale]?.[genre] ??
    ENGLISH_GENRE_FALLBACK[genre]?.[locale] ??
    genre
  );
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
