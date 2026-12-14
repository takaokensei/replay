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
      drive: 'In Drive',
      playing: 'Playing',
      completed: 'Completed',
      wishlist: 'Want to Play',
      paused: 'Paused',
      dropped: 'Dropped',
    },
    animeCollections: {
      all: 'All Anime',
      favorites: 'Favorites',
      drive: 'In Drive',
      playing: 'Watching',
      completed: 'Completed',
      wishlist: 'Plan to Watch',
      paused: 'On Hold',
      dropped: 'Dropped',
    },
    statuses: {
      playing: { label: 'Playing', shortLabel: 'Playing' },
      completed: { label: 'Completed', shortLabel: 'Completed' },
      wishlist: { label: 'Want to Play', shortLabel: 'Backlog' },
      paused: { label: 'Paused', shortLabel: 'Paused' },
      dropped: { label: 'Dropped', shortLabel: 'Dropped' },
    },
    animeStatuses: {
      playing: { label: 'Watching', shortLabel: 'Watching' },
      completed: { label: 'Completed', shortLabel: 'Completed' },
      wishlist: { label: 'Plan to Watch', shortLabel: 'Planned' },
      paused: { label: 'On Hold', shortLabel: 'On Hold' },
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
      Fantasia: 'Fantasy',
      'Ficção Científica': 'Sci-Fi',
      Drama: 'Drama',
      'Slice of Life': 'Slice of Life',
      Comédia: 'Comedy',
    },
    sort: {
      updated: 'Recently Updated',
      title: 'Title (A–Z)',
      mal_score: 'MAL Score',
      rating: 'Highest Rated',
      hours: 'Most Played',
      year: 'Release Year',
    },
    animeSort: {
      updated: 'Recently Updated',
      title: 'Title (A–Z)',
      mal_score: 'MAL Score',
      rating: 'Your Rating',
      hours: 'Most Episodes',
      year: 'Air Year',
    },
    media: {
      switcherAria: 'Library category',
      games: 'Games',
      anime: 'Anime',
      animeUnitSingular: 'anime',
      animeUnitPlural: 'anime',
      episodesShort: 'ep',
      episodesProgress: '{watched} / {total} ep',
      episodeCountLabel: 'Episodes watched',
      decreaseEpisode: 'Decrease watched episodes by 1',
      increaseEpisode: 'Add 1 watched episode',
      addOneEpisode: 'Log +1 episode',
      newAnime: 'New Anime',
      addAnime: 'Add Anime',
      addNewAnime: 'Add new anime',
      newAnimeInCollection: 'New anime in “{label}”',
      searchAnimePlaceholder: 'Search anime…',
      emptyAnimeTitle: 'No anime found',
      emptyAnimeDescription:
        'Add an anime via Tenrai / MyAnimeList search or import your MAL & AniList collection.',
      animeListAria: 'Anime list',
      studioLabel: 'Studio',
      serviceLabel: 'Service',
      filterService: 'Filter by service',
      sortAnime: 'Sort anime',
      tableEpisodes: 'Episodes',
      contextAddNewAnime: 'New anime',
      deleteAnime: 'Delete anime',
      moreAnimeOptions: 'More anime options',
      animeStatusAria: 'Anime status',
      animeNotesTextareaAria: 'Personal notes about the anime',
      viewOnMal: 'View on MyAnimeList',
    },
    profile: {
      viewProfile: 'View Profile',
      drawerTitle: 'Profile',
      drawerAria: 'Collector profile inspector',
      closeProfile: 'Close profile',
      localCollector: 'Local Collector',
      syncedAccount: 'Cloud synced',
      overviewSection: 'Library Overview',
      gamesStat: 'Games',
      animeStat: 'Anime',
      hoursLogged: 'Hours Played',
      episodesWatched: 'Episodes Watched',
      completedLabel: 'Completed',
      favoritesLabel: 'Favorites',
      averageRating: 'Avg. Rating',
      trophiesUnlocked: 'Trophies',
      highlightsSection: 'Highlights',
      topPlatform: 'Top Platform',
      topGenre: 'Favorite Genre',
      recentFavorites: 'Pinned Favorites',
      noFavoritesYet: 'Star your favorite games or anime to feature them here.',
      quickActionsSection: 'Quick Actions',
    },
    toolbar: {
      viewModeGroup: 'View mode',
      gridView: 'Grid view',
      listView: 'List view',
      searchPlaceholder: 'Search games…',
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
      showingCount: 'Showing {shown} of {total}',
      loadMore: 'Load more',
      skipToContent: 'Skip to main content',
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
      animeDiaryPlaceholder: 'Log a favorite episode, arc highlight, or watch session...',
      diaryInputAria: 'Log a new session',
      sessionDurationAria: 'Session duration in hours',
      hoursAddedHint: 'h added to total playtime',
      logSession: 'Log',
      noSessionsYet: 'No sessions logged yet. Keep memorable moments from your playthrough here.',
      animeNoSessionsYet: 'No watch sessions logged yet. Keep memorable episodes and arc thoughts here.',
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
      animeNotesPlaceholder: 'Record impressions, favorite characters, soundtracks, or where you left off...',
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
      animeSectionTitle: 'Watch Time by Service',
      subtitle: 'Total library hours compared across your platforms',
      animeSubtitle: 'Estimated anime watch hours compared across your services',
      totalAcrossLibrary: '{hours}h total',
      currentPlatformBadge: 'This game’s platform',
      animeCurrentBadge: 'This anime’s service',
      hoursLabel: 'hours played',
      animeHoursLabel: 'hours watched',
      gamesInPlatform: '{count} {unit}',
      emptyState: 'Log playtime on your games to compare hours across platforms.',
      animeEmptyState: 'Log watched episodes to compare watch time across services.',
    },
    animeInsights: {
      progressTitle: 'Episode Progress',
      progressSummary: '{watched} / {total} ep · {percent}%',
      completedSummary: 'Completed · {total} ep',
      watchedOnlySummary: '{watched} ep watched',
      episodeGridHint: 'Select an episode to update your progress',
      episodeTrackAria: 'Interactive episode tracker',
      episodeTileAria: 'Episode {episode}',
      nextUpEpisode: 'Up next: Episode {next}',
      markNextEpisode: 'Ep {next}',
      markAllComplete: 'Complete all',
      ongoingHint: 'Track episodes as they air',
      watchedTimeLabel: 'Watched',
      remainingTimeLabel: 'Remaining',
      runtimeLabel: 'Total runtime',
      doneValue: 'Finished',
      allEpisodesWatched: 'All episodes watched',
      totalUnknown: 'Total episodes unknown',
      episodesCountCaption: '{count} ep logged',
      remainingEpisodesCaption: '{count} ep left',
      perEpisodeCaption: '{minutes} min / ep',
      castTitle: 'Main Cast',
      castHint: 'Select a character for details',
      viewCharacterAria: 'View details for {name}',
      roleMain: 'Main',
      roleSupporting: 'Supporting',
      characterAlsoKnownAs: 'Also known as',
      characterBioTitle: 'Biography',
      characterNoBio: 'No character biography available on AniList yet.',
      characterShowSpoilers: 'Show spoiler details ({count})',
      characterHideSpoilers: 'Hide spoilers',
      characterSpoilerNotice: 'Plot spoilers hidden by default',
      characterAgeLabel: 'Age',
      characterGenderLabel: 'Gender',
      characterBirthdayLabel: 'Birthday',
      characterBloodTypeLabel: 'Blood type',
      characterFavouritesLabel: 'AniList favorites',
      characterVoiceActorTitle: 'Voice Actor',
      characterJapaneseVoice: 'Japanese voice',
      characterViewOnAniList: 'View on AniList',
      characterPrev: 'Previous character',
      characterNext: 'Next character',
      characterZoomPortraitAria: 'Zoom portrait of {name}',
      characterClosePortraitAria: 'Close portrait viewer',
      nativeTitleLabel: 'Original title',
      seasonLabel: 'Season',
      formatLabel: 'Format',
      sourceLabel: 'Source',
      durationLabel: 'Episode length',
      seasons: {
        WINTER: 'Winter',
        SPRING: 'Spring',
        SUMMER: 'Summer',
        FALL: 'Fall',
      },
      formats: {
        TV: 'TV Series',
        TV_SHORT: 'TV Short',
        MOVIE: 'Movie',
        OVA: 'OVA',
        ONA: 'ONA',
        SPECIAL: 'Special',
      },
      sources: {
        MANGA: 'Manga',
        LIGHT_NOVEL: 'Light Novel',
        ORIGINAL: 'Original',
        VISUAL_NOVEL: 'Visual Novel',
        VIDEO_GAME: 'Video Game',
        NOVEL: 'Novel',
      },
    },
    driveWatch: {
      watchButton: 'Watch',
      watchEpisodeButton: 'Watch · Ep {episode}',
      linkedToDriveCaption: 'Google Drive · {name}',
      modalTitle: 'Watch {title}',
      pickerSubtitle: 'Link a folder or video file from your Google Drive.',
      playerSubtitle: 'Playing directly from your linked Google Drive library.',
      connectHeading: 'Connect Google Drive',
      connectDescription:
        'Browse your anime folders and stream your episodes directly from Google Drive without leaving REPLAY.',
      signInWithGoogle: 'Sign in with Google',
      readOnlyNotice:
        'Read-only access — REPLAY never edits, moves, or deletes your Google Drive files.',
      readOnlyShort: 'Read-only Google Drive access',
      connectCancelled: 'Google sign-in was cancelled.',
      connectError: 'Could not connect to Google Drive right now.',
      sessionExpired: 'Your Google Drive session expired. Please sign in again.',
      loadError: 'Could not load files from Google Drive.',
      searchPlaceholder: 'Search folders or videos in Google Drive…',
      searchButton: 'Search',
      allDrive: 'All Drive',
      myDrive: 'My Drive',
      searchingDrive: 'Searching Google Drive…',
      emptyResults: 'No matching folders or videos found',
      emptyResultsHint:
        'Try another title, or click "All Drive" to browse your folders manually.',
      folderLabel: 'Folder',
      videoLabel: 'Video',
      linkFolder: 'Link folder',
      watchNow: 'Watch',
      loadingEpisodes: 'Loading episodes from Google Drive…',
      noVideosInFolder: 'No videos found in this folder',
      noVideosInFolderHint:
        'Choose another folder or select a video file directly.',
      episodesInFolder: 'Episodes in folder',
      markEpisodeWatched: 'Mark Ep {episode} watched',
      openInDrive: 'Open in Drive',
      changeSource: 'Change folder or video',
      unlinkSource: 'Unlink',
      backToPlayer: 'Back to player',
      refreshFolder: 'Refresh',
      orDivider: 'or play locally',
      openLocalVideo: 'Open local video files',
      openLocalVideoHint: 'Play MP4 or WebM episodes directly in the cinema player',
      localSourceLabel: 'Local file',
    },
    cinemaPlayer: {
      closePlayer: 'Exit player',
      play: 'Play',
      pause: 'Pause',
      rewind10: 'Rewind 10 seconds',
      forward10: 'Forward 10 seconds',
      skipIntro: 'Skip Intro',
      mute: 'Mute',
      unmute: 'Unmute',
      volumeAria: 'Volume',
      timelineAria: 'Playback timeline',
      playbackSpeed: 'Playback speed',
      speedOptionNormal: 'Normal',
      episodesButton: 'Episodes',
      episodesDrawerTitle: 'Episodes',
      nextEpisode: 'Next episode',
      upNextLabel: 'Up Next',
      upNextCountdown: 'Starting in {seconds}s',
      playNextNow: 'Play Next',
      cancelAutoPlay: 'Cancel',
      enterFullscreen: 'Enter fullscreen',
      exitFullscreen: 'Exit fullscreen',
      pictureInPicture: 'Picture-in-Picture',
      directStreamBadge: 'Cinema Stream',
      transcodeBadge: 'Cinema Live Transcode',
      cloudPlayerBadge: 'Drive Cloud',
      switchToCloudPlayer: 'Drive Cloud Player',
      switchToDirectPlayer: 'Cinema OSD Player',
      transcodingHint: 'Optimizing video format for browser playback…',
      streamFallbackHint: 'Format not playable directly in browser — switched to Drive Cloud player.',
      buffering: 'Buffering…',
      markedWatched: 'Ep {episode} watched',
      shortcutsCaption: 'Space play · ←/→ seek · C captions · S skip intro · F fullscreen',
      localModeBadge: 'Local Video',
      rewindSeconds: 'Rewind {seconds} seconds',
      forwardSeconds: 'Forward {seconds} seconds',
      settingsButton: 'Settings',
      settingsTitle: 'Playback settings',
      settingsBack: 'Back',
      autoplayNext: 'Autoplay next',
      audioTrack: 'Audio',
      audioDefault: 'Default',
      audioUnavailable: 'Single audio track',
      subtitles: 'Subtitles / CC',
      subtitlesOff: 'Off',
      subtitlesUnavailable: 'No embedded text subtitles',
      loadSubtitleFile: 'Load .srt / .vtt file…',
      subtitleLoaded: 'Subtitles: {label}',
      subtitleSize: 'Subtitle size',
      subtitleSizeSmall: 'Small',
      subtitleSizeMedium: 'Medium',
      subtitleSizeLarge: 'Large',
      seekInterval: 'Skip interval',
      streamMode: 'Playback mode',
      resumedFrom: 'Resumed from {time}',
      restartEpisode: 'Restart',
      on: 'On',
      off: 'Off',
      bitmapSubtitleNote:
        'Image subtitles (PGS/VobSub) cannot be shown as WebVTT — load an external .srt or .vtt file below.',
      subtitleStyle: 'Subtitle style',
      subtitleStyleShadow: 'Cinema',
      subtitleStyleGlass: 'Glass',
      subtitleStyleHighContrast: 'Contrast',
      subtitleOffset: 'Subtitle sync',
      subtitleOffsetReset: 'Reset',
      fitOriginal: 'Fit to screen',
      fitFill: 'Fill screen',
      shortcutsTitle: 'Keyboard shortcuts',
      shortcutsHintHoldSpeed: 'Hold video stage for 2× speed',
      holdSpeedActive: '2× Speed',
      remainingTimeLeft: '{time} left',
      playbackErrorTitle: 'Unable to play this video',
      playbackErrorSubtitle:
        'The stream was interrupted or this codec is not directly supported by the browser.',
      retryPlayback: 'Retry',
      tryLiveTranscode: 'Live Transcode',
    },
    mobile: {
      tabLibrary: 'Library',
      tabPlaying: 'Playing',
      tabFavorites: 'Favorites',
      tabCompleted: 'Completed',
      tabWishlist: 'Backlog',
    },
    animeMobile: {
      tabLibrary: 'Library',
      tabPlaying: 'Watching',
      tabFavorites: 'Favorites',
      tabCompleted: 'Completed',
      tabWishlist: 'Planned',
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
    gameForm: {
      titleEditAnime: 'Edit Anime',
      titleEditGame: 'Edit Game',
      titleAddAnime: 'Add Anime',
      titleAddGame: 'Add to Library',
      descEdit: 'Update status, cover artwork, or personal notes for this title.',
      descSearchAnime: 'Search covers, synopses, and episodes via Tenrai / MyAnimeList.',
      descSearchGame: 'Find official cover artwork and metadata in the Steam catalog.',
      descDetails: 'Review the essential details before saving to your collection.',
      modeTablistAria: 'Entry mode',
      tabSearchCover: 'Find Cover',
      tabSearchAnime: 'Search MAL (Tenrai)',
      tabSearchSteam: 'Search Steam',
      tabDetailsEdit: 'Details',
      tabDetailsNew: 'Manual / Details',
      searchAnimePlaceholder: 'Search anime (e.g. Frieren, Steins;Gate, Vinland Saga)',
      searchGamePlaceholder: 'Search title (e.g. Elden Ring, Hades, Portal 2)',
      searchAnimeAria: 'Search cover and metadata on MyAnimeList via Tenrai',
      searchGameAria: 'Search cover and metadata in the Steam catalog',
      clearSearchAria: 'Clear catalog search',
      resultsAnimeAria: 'MyAnimeList catalog results',
      resultsSteamAria: 'Steam catalog results',
      officialSteamCover: 'Official Steam cover',
      chooseAction: 'Select',
      emptyAnimeCatalog: 'No anime found in the MyAnimeList / Tenrai catalog.',
      emptySteamCatalog: 'No titles found in the Steam catalog.',
      catalogUnavailable: 'Unable to reach the catalog right now.',
      catalogSearchError: 'Search failed',
      addManuallyPrompt: 'Add “{query}” manually',
      autoFillTitle: 'Automatic fill',
      autoFillAnimeHint: 'Type any anime title to import official MyAnimeList artwork, studio, episodes, and synopsis via Tenrai.',
      autoFillGameHint: 'Type any game title to import high-resolution cover art, studio, genre, and synopsis.',
      filledFromSteam: 'Cover and details filled from the Steam catalog',
      filledFromMal: 'Cover and details filled from MyAnimeList',
      changeSelection: 'Change',
      newGameFallback: 'New Game',
      newAnimeFallback: 'New Anime',
      titleLabelGame: 'Game title',
      titleLabelAnime: 'Anime title',
      titlePlaceholderGame: 'e.g. Metaphor: ReFantazio',
      titlePlaceholderAnime: 'e.g. Frieren: Beyond Journey’s End',
      developerLabelGame: 'Studio / Developer',
      developerLabelAnime: 'Animation studio',
      developerPlaceholderGame: 'e.g. Atlus',
      developerPlaceholderAnime: 'e.g. Madhouse',
      inYourLibrary: 'In your library',
      statusLabel: 'Status',
      platformLabelGame: 'Platform',
      platformLabelAnime: 'Service / Platform',
      genreLabel: 'Genre',
      starsAria: '{count} stars',
      favoriteLabel: 'Favorite',
      moreDetailsTitle: 'More details & notes',
      moreDetailsFilled: 'Year, playtime, custom cover, summary, and notes',
      moreDetailsOptional: 'Optional · Year, playtime, cover, and personal notes',
      releaseYearLabel: 'Release year',
      episodesWatchedLabel: 'Watched eps',
      totalEpisodesLabel: 'Total eps',
      hoursPlayedLabel: 'Hours played',
      coverUrlLabel: 'Cover URL or editorial sleeve',
      chooseCoverAria: 'Select {label}',
      summaryLabel: 'Short summary',
      summaryPlaceholderGame: 'A sentence about the world or feel of the game',
      summaryPlaceholderAnime: 'A sentence about the premise or mood of the anime',
      notesLabel: 'Personal notes',
      notesPlaceholder: 'Impressions, builds, goals, or current progress…',
      cancel: 'Cancel',
      backToDetails: 'Back to Details',
      fillManually: 'Enter Manually',
      saving: 'Saving…',
      saveChanges: 'Save Changes',
      addGameAction: 'Add Game',
      addAnimeAction: 'Add Anime',
      saveErrorFallback: 'Could not save this title.',
    },
    importExport: {
      dialogTitle: 'Import & Export Library',
      dialogDescription: 'Bring your collection from Playnite, Steam, MyAnimeList, or AniList, or back up to JSON and CSV.',
      transferModeAria: 'Transfer mode',
      tabImport: 'Import',
      tabExport: 'Export',
      sourceFile: 'File (JSON/CSV)',
      sourceEditor: 'JSON/CSV Editor',
      sourceSteam: 'Steam',
      sourceMal: 'MyAnimeList',
      sourceAniList: 'AniList',
      unitGameSingular: 'game',
      unitGamePlural: 'games',
      unitAnimeSingular: 'anime',
      unitAnimePlural: 'anime',
      unitTitleSingular: 'title',
      unitTitlePlural: 'titles',
      fileDropTitle: 'Click to select or drop a .json or .csv file',
      fileDropSubtitle: 'Compatible with REPLAY, Playnite (JSON/CSV), Epic/Heroic, and spreadsheets',
      orEditInApp: 'Or paste / edit JSON & CSV directly in-app',
      fileTooLarge: 'File exceeds the 2 MB limit.',
      fileReadError: 'Could not read the selected file.',
      editorFormatAria: 'Editor format',
      loadLibrary: 'Load library',
      sampleTemplate: 'Sample',
      formatJson: 'Format JSON',
      copyTextAria: 'Copy text',
      clearEditorAria: 'Clear editor',
      editorTextareaAria: 'Integrated JSON and CSV editor',
      editorPlaceholder: 'Paste JSON (REPLAY, Playnite, Heroic) or CSV with header (Title, Platform, Status, HoursPlayed…)…',
      editorFormatJsonError: 'Formatting is available when the editor contains valid JSON.',
      editorParseError: 'Could not parse the provided text.',
      editorInvalidFormat: 'Invalid JSON or CSV format.',
      editorAutoReady: 'Automatic JSON and CSV detection ready.',
      editorLinesShort: 'ln',
      newCountLabel: 'new',
      existingCountLabel: 'existing',
      updateDuplicatesInline: 'Update hours/episodes for existing titles',
      previewButton: 'Preview',
      saving: 'Saving…',
      importAndSave: 'Import & Save',
      steamLabel: 'SteamID64, custom URL name, or profile link',
      steamPlaceholder: 'e.g. steamcommunity.com/id/your_profile',
      steamHint: 'Your Steam profile needs “Game details” set to Public in privacy settings.',
      steamFetchError: 'Could not load games from this Steam profile.',
      steamProfileLabel: 'Steam Profile ({count} games found)',
      steamGenericError: 'Error querying Steam.',
      anilistLabel: 'AniList username',
      malLabel: 'MyAnimeList username',
      anilistPlaceholder: 'e.g. your_anilist_username',
      malPlaceholder: 'e.g. your_mal_username',
      anilistHint: 'Imports covers, synopses, watched episodes, and scores directly from the public AniList API.',
      malHint: 'Imports your public MyAnimeList library with high-resolution covers and episode progress.',
      animeFetchError: 'Could not load anime from this {provider} account.',
      animeGenericError: 'Error querying anime account.',
      animePreviewLabel: '{provider} ({count} anime found)',
      searchButton: 'Fetch',
      previewSummary: '{fresh} new · {duplicates} already in library',
      additionalItems: '+ {count} more {unit}',
      updateDuplicatesPreview: 'Update {metric} for {count} existing {unit}',
      metricEpisodes: 'watched episodes',
      metricHours: 'hours played',
      cancel: 'Cancel',
      importingCount: 'Importing {count} {unit}…',
      importCount: 'Import {count} {unit}',
      importedSingular: '{count} {unit} imported',
      importedPlural: '{count} {unit} imported',
      updatedSingular: '{count} {unit} updated',
      updatedPlural: '{count} {unit} updated',
      joinAnd: ' and ',
      importSuccess: '{summary} successfully.',
      allAlreadyInLibrary: 'All {unit} in this list are already in your library.',
      importFailed: 'Failed to import {unit}.',
      exportJsonTitle: 'Full Backup (.json)',
      exportJsonDesc: 'Includes notes, play diary, goals, ratings, and covers ({count} titles).',
      downloadJson: 'Download JSON',
      openInEditor: 'Open in editor',
      exportCsvTitle: 'Spreadsheet (.csv)',
      exportCsvDesc: 'Universal format compatible with Apple Numbers, Excel, Notion, and Playnite.',
      downloadCsv: 'Download CSV',
      apiEndpointTitle: 'Authenticated export endpoint',
      copied: 'Copied',
      copyUrl: 'Copy URL',
      apiSignedInHint: 'Your account is connected: JSON downloads use this endpoint directly.',
      apiSignedOutHint: 'Sign in with Google to sync in the cloud and query this endpoint with a Bearer token.',
    },
    batch: {
      barAria: 'Batch selection actions',
      selectButton: 'Select',
      cancelSelect: 'Cancel',
      selectedCount: '{count} selected',
      selectAll: 'Select all',
      status: 'Status',
      favorite: 'Favorite',
      addToList: 'Add to list',
      delete: 'Delete',
      done: 'Done',
      newListAction: 'New list…',
      updatedStatus: 'Updated status for {count} titles.',
      updatedFavorites: 'Added {count} titles to Favorites.',
      addedToList: 'Added {count} titles to “{name}”.',
      deletedItems: 'Removed {count} titles.',
    },
    customLists: {
      sectionTitle: 'Lists',
      newListAria: 'Create new list',
      placeholder: 'New list name…',
      create: 'Create',
      rename: 'Rename list',
      deleteList: 'Delete list',
      addToListSub: 'Add to list',
      emptyHint: 'Create custom lists like “Masterpieces” or “Weekend Watch”.',
      listEmptyTitle: 'This list is empty',
      listEmptyDescription: 'Pick existing titles from your library, right-click any card, or use Select mode.',
      createdToast: 'Created list “{name}”.',
      removedToast: 'Deleted list “{name}”.',
      addTitlesButton: 'Add from library',
      pickerTitle: 'Add to “{name}”',
      pickerSubtitle: 'Select any title already in your library to include in this list.',
      pickerSearchPlaceholder: 'Filter your library…',
      pickerAllFilter: 'All',
      pickerInListFilter: 'In list ({count})',
      pickerCount: '{count} in this list',
      pickerDone: 'Done',
      pickerEmptyLibrary: 'No matching titles in your library.',
    },
    activeFilters: {
      clearAll: 'Clear all',
      searchLabel: 'Search',
      listLabel: 'List',
      removeFilter: 'Remove filter {label}',
    },
    quickSync: {
      buttonLabel: 'Quick Sync',
      syncing: 'Syncing…',
      title: 'Sync (MyAnimeList / AniList)',
      subtitle: 'Updates episodes, status, scores, and real completion dates without overwriting covers, wallpapers, or personal notes.',
      providerLabel: 'Service',
      usernamePlaceholder: 'Enter username…',
      syncNow: 'Sync now',
      upToDate: 'Library is already up to date.',
      summaryToast: 'Synced: {updated} updated, {added} added.',
      errorToast: 'Could not sync right now. Check username and connection.',
      malConnectButton: 'Connect MyAnimeList',
      malConnecting: 'Connecting to MyAnimeList…',
      malConnectedAs: 'Connected as {username}',
      malDisconnect: 'Disconnect',
      malSyncOAuthButton: 'Sync list & real dates',
      malOAuthDescription: 'Authenticate your MyAnimeList account via OAuth to import real finish dates for your annual goals.',
      malSetupHint: 'Set MAL_CLIENT_ID in Settings > Secrets and register the callback URL in your MAL API app.',
      malPopupBlocked: 'Please allow popups for this site to sign in with MyAnimeList.',
      malDatesSyncedToast: '{dated} dates synced · {updated} updated · {added} added.',
    },
    annualGoals: {
      title: '{year} Goals',
      editGoal: 'Edit targets',
      saveGoal: 'Save',
      animeGoalLabel: 'Anime',
      gamesGoalLabel: 'Games',
      completedOf: '{done} of {target}',
      monthlyTimeline: 'Monthly completions',
      noCompletionsYet: 'No dated completions recorded in {year}.',
      undatedNotice: '{count} completed anime do not have a real completion date yet.',
      connectMalForDates: 'Connect MyAnimeList to import real dates',
      syncMalDatesNow: 'Sync MyAnimeList dates',
      yearLabel: 'Year',
    },
    pwa: {
      installApp: 'Install REPLAY App…',
      installHintIosTitle: 'Install REPLAY on your device',
      installHintIosStep1: 'Tap the Share button in Safari.',
      installHintIosStep2: 'Choose “Add to Home Screen”.',
      installGotIt: 'Done',
      offlineBadge: 'Offline mode',
      offlineDescription: 'Browsing local cached library',
    },
    pgSync: {
      ariaLabel: 'PostgreSQL sync status',
      title: 'PostgreSQL Sync',
      syncedBadge: 'Synced',
      localBadge: 'Local',
      syncingBadge: 'Syncing…',
      offlineBadge: 'Offline',
      queuedBadge: '{count} queued',
      errorBadge: 'Sync issue ({count})',
      syncedDescription: 'Connected to PostgreSQL. All library changes are saved.',
      localDescription: 'Changes are stored locally on this device. Sign in to sync with PostgreSQL.',
      syncingDescription: 'Replaying queued offline changes to PostgreSQL…',
      offlineDescription: 'You are offline. New changes will queue automatically.',
      offlineWithQueueDescription: 'Offline with {count} pending change(s) waiting to sync when back online.',
      queuedDescription: '{count} change(s) queued for PostgreSQL sync.',
      errorDescription: 'Could not reach PostgreSQL. Queued changes remain safely saved.',
      pendingChangesLabel: 'Offline queue',
      lastSyncedLabel: 'Last synced',
      neverSynced: 'Not yet synced',
      syncNowButton: 'Sync now',
      retrySyncButton: 'Retry sync',
      signInToSyncButton: 'Sign in to enable PostgreSQL sync',
      clearQueueButton: 'Discard queue',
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
      drive: 'ドライブ内',
      playing: 'プレイ中',
      completed: 'クリア済み',
      wishlist: '遊びたい',
      paused: '一時中断',
      dropped: '中断済み',
    },
    animeCollections: {
      all: 'すべてのアニメ',
      favorites: 'お気に入り',
      drive: 'ドライブ内',
      playing: '視聴中',
      completed: '視聴完了',
      wishlist: '見たい',
      paused: '一時停止',
      dropped: '視聴中断',
    },
    statuses: {
      playing: { label: 'プレイ中', shortLabel: 'プレイ中' },
      completed: { label: 'クリア済み', shortLabel: 'クリア済み' },
      wishlist: { label: '遊びたい', shortLabel: '積みゲー' },
      paused: { label: '一時中断', shortLabel: '中断中' },
      dropped: { label: '中断済み', shortLabel: '断念' },
    },
    animeStatuses: {
      playing: { label: '視聴中', shortLabel: '視聴中' },
      completed: { label: '視聴完了', shortLabel: '完了' },
      wishlist: { label: '見たい', shortLabel: '予定' },
      paused: { label: '一時停止', shortLabel: '保留' },
      dropped: { label: '視聴中断', shortLabel: '中断' },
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
      Fantasia: 'ファンタジー',
      'Ficção Científica': 'SF',
      Drama: 'ドラマ',
      'Slice of Life': '日常',
      Comédia: 'コメディ',
    },
    sort: {
      updated: '最近の更新順',
      title: 'タイトル順 (A–Z)',
      mal_score: 'MALスコア順',
      rating: '評価の高い順',
      hours: 'プレイ時間順',
      year: '発売年順',
    },
    animeSort: {
      updated: '最近の更新順',
      title: 'タイトル順 (A–Z)',
      mal_score: 'MALスコア順',
      rating: '自分の評価順',
      hours: '視聴話数順',
      year: '放送年順',
    },
    media: {
      switcherAria: 'ライブラリカテゴリ',
      games: 'ゲーム',
      anime: 'アニメ',
      animeUnitSingular: '作品',
      animeUnitPlural: '作品',
      episodesShort: '話',
      episodesProgress: '{watched} / {total} 話',
      episodeCountLabel: '視聴済み話数',
      decreaseEpisode: '1話減らす',
      increaseEpisode: '1話増やす',
      addOneEpisode: '+1話を記録',
      newAnime: 'アニメを追加',
      addAnime: 'アニメを追加',
      addNewAnime: '新しいアニメを追加',
      newAnimeInCollection: '「{label}」にアニメを追加',
      searchAnimePlaceholder: 'アニメを検索…',
      emptyAnimeTitle: 'アニメが見つかりません',
      emptyAnimeDescription:
        'Tenrai / MyAnimeList 検索から作品を追加するか、MAL・AniListのリストをインポートできます。',
      animeListAria: 'アニメ一覧',
      studioLabel: '制作会社',
      serviceLabel: '配信サービス',
      filterService: '配信サービスで絞り込み',
      sortAnime: 'アニメを並び替え',
      tableEpisodes: '話数',
      contextAddNewAnime: '新しいアニメ',
      deleteAnime: 'アニメを削除',
      moreAnimeOptions: 'その他のアニメオプション',
      animeStatusAria: 'アニメのステータス',
      animeNotesTextareaAria: 'アニメに関するメモ',
      viewOnMal: 'MyAnimeListで見る',
    },
    profile: {
      viewProfile: 'プロフィールを表示',
      drawerTitle: 'プロフィール',
      drawerAria: 'コレクタープロフィール',
      closeProfile: 'プロフィールを閉じる',
      localCollector: 'ローカルコレクション',
      syncedAccount: 'クラウド同期中',
      overviewSection: 'ライブラリ概要',
      gamesStat: 'ゲーム',
      animeStat: 'アニメ',
      hoursLogged: '総プレイ時間',
      episodesWatched: '視聴話数',
      completedLabel: '完了',
      favoritesLabel: 'お気に入り',
      averageRating: '平均評価',
      trophiesUnlocked: '実績・トロフィー',
      highlightsSection: 'ハイライト',
      topPlatform: '主なプラットフォーム',
      topGenre: '定番ジャンル',
      recentFavorites: 'お気に入り作品',
      noFavoritesYet: 'お気に入りに登録した作品がここに表示されます。',
      quickActionsSection: 'クイック操作',
    },
    toolbar: {
      viewModeGroup: '表示形式',
      gridView: 'グリッド表示',
      listView: 'リスト表示',
      searchPlaceholder: 'ゲームを検索…',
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
      showingCount: '{total}件中 {shown}件を表示',
      loadMore: 'さらに表示',
      skipToContent: 'メインコンテンツへスキップ',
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
      animeDiaryPlaceholder: '印象的なエピソードや名シーン、視聴メモを記録...',
      diaryInputAria: '新しいセッションを記録',
      sessionDurationAria: 'セッション時間（時間）',
      hoursAddedHint: '時間を合計に加算',
      logSession: '記録',
      noSessionsYet: 'まだ記録がありません。冒険のハイライトを残しておきましょう。',
      animeNoSessionsYet: 'まだ視聴記録がありません。印象に残った回や感想を残しておきましょう。',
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
      animeNotesPlaceholder: '感想、好きなキャラクター、音楽、次回再開時のメモなどを記録...',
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
      animeSectionTitle: 'サービス別の視聴時間',
      subtitle: 'ライブラリ全体のプレイ時間をプラットフォームごとに比較',
      animeSubtitle: 'アニメの推定視聴時間を配信サービスごとに比較',
      totalAcrossLibrary: '合計 {hours}時間',
      currentPlatformBadge: 'このゲームのプラットフォーム',
      animeCurrentBadge: 'このアニメのサービス',
      hoursLabel: '時間プレイ',
      animeHoursLabel: '時間視聴',
      gamesInPlatform: '{count}{unit}',
      emptyState: 'プレイ時間を記録するとプラットフォーム別の比較グラフが表示されます。',
      animeEmptyState: '視聴話数を記録するとサービス別の比較グラフが表示されます。',
    },
    animeInsights: {
      progressTitle: 'エピソード進捗',
      progressSummary: '{watched} / {total} 話 · {percent}%',
      completedSummary: '視聴完了 · 全{total}話',
      watchedOnlySummary: '{watched}話 視聴済み',
      episodeGridHint: '話数をクリックして進捗を更新',
      episodeTrackAria: 'エピソード進捗トラッカー',
      episodeTileAria: '第{episode}話',
      nextUpEpisode: '次は第{next}話',
      markNextEpisode: '第{next}話',
      markAllComplete: '全話完了',
      ongoingHint: '放送に合わせて視聴話数を記録',
      watchedTimeLabel: '視聴済み時間',
      remainingTimeLabel: '残り時間',
      runtimeLabel: '総再生時間',
      doneValue: '完了',
      allEpisodesWatched: '全話視聴済み',
      totalUnknown: '全話数未定',
      episodesCountCaption: '{count}話を視聴',
      remainingEpisodesCaption: '残り{count}話',
      perEpisodeCaption: '約{minutes}分 / 話',
      castTitle: '主なキャラクター',
      castHint: 'クリックして詳細を表示',
      viewCharacterAria: '{name}の詳細を表示',
      roleMain: 'メイン',
      roleSupporting: 'サブ',
      characterAlsoKnownAs: '別名',
      characterBioTitle: 'プロフィール',
      characterNoBio: 'AniListにキャラクター紹介はまだ登録されていません。',
      characterShowSpoilers: 'ネタバレを表示 ({count})',
      characterHideSpoilers: 'ネタバレを隠す',
      characterSpoilerNotice: '物語のネタバレは非表示になっています',
      characterAgeLabel: '年齢',
      characterGenderLabel: '性別',
      characterBirthdayLabel: '誕生日',
      characterBloodTypeLabel: '血液型',
      characterFavouritesLabel: 'お気に入り数',
      characterVoiceActorTitle: '声優',
      characterJapaneseVoice: '日本語ボイス',
      characterViewOnAniList: 'AniListで見る',
      characterPrev: '前のキャラクター',
      characterNext: '次のキャラクター',
      characterZoomPortraitAria: '{name}の画像を拡大',
      characterClosePortraitAria: '画像ビューアーを閉じる',
      nativeTitleLabel: '原題',
      seasonLabel: '放送時期',
      formatLabel: '形式',
      sourceLabel: '原作',
      durationLabel: '1話あたり',
      seasons: {
        WINTER: '冬',
        SPRING: '春',
        SUMMER: '夏',
        FALL: '秋',
      },
      formats: {
        TV: 'TVアニメ',
        TV_SHORT: 'ショートアニメ',
        MOVIE: '劇場版',
        OVA: 'OVA',
        ONA: 'ONA',
        SPECIAL: 'スペシャル',
      },
      sources: {
        MANGA: '漫画',
        LIGHT_NOVEL: 'ライトノベル',
        ORIGINAL: 'オリジナル',
        VISUAL_NOVEL: 'ビジュアルノベル',
        VIDEO_GAME: 'ゲーム',
        NOVEL: '小説',
      },
    },
    driveWatch: {
      watchButton: '視聴する',
      watchEpisodeButton: '視聴 · 第{episode}話',
      linkedToDriveCaption: 'Google Drive · {name}',
      modalTitle: '{title} を視聴',
      pickerSubtitle: 'Google Drive 内のフォルダまたは動画ファイルをリンクします。',
      playerSubtitle: 'リンクされた Google Drive から再生しています。',
      connectHeading: 'Google Drive に接続',
      connectDescription:
        'Google Drive に保存したアニメのフォルダやエピソードを REPLAY 内から直接視聴できます。',
      signInWithGoogle: 'Google でログイン',
      readOnlyNotice:
        '読み取り専用アクセスです。Google Drive のファイルを変更・削除することはありません。',
      readOnlyShort: 'Google Drive 読み取り専用アクセス',
      connectCancelled: 'Google ログインがキャンセルされました。',
      connectError: '現在 Google Drive に接続できませんでした。',
      sessionExpired: 'Google Drive のセッションが切れました。再度ログインしてください。',
      loadError: 'Google Drive のファイルを読み込めませんでした。',
      searchPlaceholder: 'Google Drive 内のフォルダや動画を検索…',
      searchButton: '検索',
      allDrive: 'すべて表示',
      myDrive: 'マイドライブ',
      searchingDrive: 'Google Drive を検索中…',
      emptyResults: '一致するフォルダや動画が見つかりませんでした',
      emptyResultsHint:
        '別のキーワードで検索するか、「すべて表示」からフォルダを選択してください。',
      folderLabel: 'フォルダ',
      videoLabel: '動画',
      linkFolder: 'フォルダをリンク',
      watchNow: '再生',
      loadingEpisodes: 'Google Drive からエピソードを読み込み中…',
      noVideosInFolder: 'このフォルダ内に動画ファイルがありません',
      noVideosInFolderHint:
        '別のフォルダを選ぶか、動画ファイルを直接選択してください。',
      episodesInFolder: 'フォルダ内のエピソード',
      markEpisodeWatched: '第{episode}話を視聴済みにする',
      openInDrive: 'Drive で開く',
      changeSource: 'フォルダ・動画を変更',
      unlinkSource: 'リンク解除',
      backToPlayer: 'プレーヤーに戻る',
      refreshFolder: '更新',
      orDivider: 'またはローカル動画',
      openLocalVideo: 'ローカル動画ファイルを開く',
      openLocalVideoHint: 'MP4・WebM のエピソードをシネマプレーヤーで直接再生',
      localSourceLabel: 'ローカル動画',
    },
    cinemaPlayer: {
      closePlayer: 'プレーヤーを閉じる',
      play: '再生',
      pause: '一時停止',
      rewind10: '10秒戻す',
      forward10: '10秒送る',
      skipIntro: 'OPをスキップ',
      mute: 'ミュート',
      unmute: 'ミュート解除',
      volumeAria: '音量',
      timelineAria: '再生シークバー',
      playbackSpeed: '再生速度',
      speedOptionNormal: '標準',
      episodesButton: 'エピソード',
      episodesDrawerTitle: 'エピソード一覧',
      nextEpisode: '次のエピソード',
      upNextLabel: '次のエピソード',
      upNextCountdown: '{seconds}秒後に再生',
      playNextNow: '今すぐ再生',
      cancelAutoPlay: 'キャンセル',
      enterFullscreen: 'フルスクリーン',
      exitFullscreen: 'フルスクリーン解除',
      pictureInPicture: 'ピクチャ・イン・ピクチャ',
      directStreamBadge: 'シネマ再生',
      transcodeBadge: 'リアルタイム変換再生',
      cloudPlayerBadge: 'Drive クラウド',
      switchToCloudPlayer: 'Drive クラウド再生',
      switchToDirectPlayer: 'シネマ OSD 再生',
      transcodingHint: 'ブラウザ再生向けに映像形式を最適化しています…',
      streamFallbackHint: 'この形式はブラウザ直接再生に非対応のため Drive クラウド再生に切り替えました。',
      buffering: '読み込み中…',
      markedWatched: '第{episode}話を視聴済み',
      shortcutsCaption: 'Space 再生 · ←/→ シーク · C 字幕 · S OPスキップ · F 全画面',
      localModeBadge: 'ローカル動画',
      rewindSeconds: '{seconds}秒戻す',
      forwardSeconds: '{seconds}秒送る',
      settingsButton: '設定',
      settingsTitle: '再生設定',
      settingsBack: '戻る',
      autoplayNext: '次の話を自動再生',
      audioTrack: '音声',
      audioDefault: 'デフォルト',
      audioUnavailable: '単一音声トラック',
      subtitles: '字幕 / CC',
      subtitlesOff: 'オフ',
      subtitlesUnavailable: '埋め込みテキスト字幕なし',
      loadSubtitleFile: '.srt / .vtt ファイルを読み込む…',
      subtitleLoaded: '字幕: {label}',
      subtitleSize: '字幕サイズ',
      subtitleSizeSmall: '小',
      subtitleSizeMedium: '中',
      subtitleSizeLarge: '大',
      seekInterval: 'スキップ間隔',
      streamMode: '再生モード',
      resumedFrom: '{time} から再開しました',
      restartEpisode: '最初から',
      on: 'オン',
      off: 'オフ',
      bitmapSubtitleNote:
        '画像字幕 (PGS/VobSub) は WebVTT 表示非対応のため、下のボタンから外部 .srt/.vtt を読み込めます。',
      subtitleStyle: '字幕スタイル',
      subtitleStyleShadow: 'シネマ',
      subtitleStyleGlass: 'グラス',
      subtitleStyleHighContrast: '高コントラスト',
      subtitleOffset: '字幕タイミング調整',
      subtitleOffsetReset: 'リセット',
      fitOriginal: '画面に合わせる',
      fitFill: '画面いっぱいに拡大',
      shortcutsTitle: 'キーボードショートカット',
      shortcutsHintHoldSpeed: '映像を長押しで 2× 早送り',
      holdSpeedActive: '2× 倍速',
      remainingTimeLeft: '残り {time}',
      playbackErrorTitle: '動画を再生できません',
      playbackErrorSubtitle:
        'ストリームが中断されたか、ブラウザが直接対応していないコーデックです。',
      retryPlayback: '再試行',
      tryLiveTranscode: 'リアルタイム変換',
    },
    mobile: {
      tabLibrary: 'ライブラリ',
      tabPlaying: 'プレイ中',
      tabFavorites: 'お気に入り',
      tabCompleted: 'クリア済み',
      tabWishlist: '遊びたい',
    },
    animeMobile: {
      tabLibrary: 'ライブラリ',
      tabPlaying: '視聴中',
      tabFavorites: 'お気に入り',
      tabCompleted: '視聴完了',
      tabWishlist: '見たい',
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
    gameForm: {
      titleEditAnime: 'アニメを編集',
      titleEditGame: 'ゲームを編集',
      titleAddAnime: 'アニメを追加',
      titleAddGame: 'ライブラリに追加',
      descEdit: 'ステータス、カバー画像、個人メモを更新します。',
      descSearchAnime: 'Tenrai / MyAnimeList からカバー、あらすじ、話数を検索します。',
      descSearchGame: 'Steam カタログから公式カバーとメタデータを検索します。',
      descDetails: 'コレクションに保存する前に基本情報を確認します。',
      modeTablistAria: '登録モード',
      tabSearchCover: 'カバーを検索',
      tabSearchAnime: 'MAL (Tenrai) で検索',
      tabSearchSteam: 'Steam で検索',
      tabDetailsEdit: '詳細',
      tabDetailsNew: '手動 / 詳細',
      searchAnimePlaceholder: 'アニメを検索（例: フリーレン, Steins;Gate, ヴィンランド・サガ）',
      searchGamePlaceholder: 'タイトルを検索（例: Elden Ring, Hades, Portal 2）',
      searchAnimeAria: 'Tenrai 経由で MyAnimeList のカバーと情報を検索',
      searchGameAria: 'Steam カタログでカバーと情報を検索',
      clearSearchAria: 'カタログ検索をクリア',
      resultsAnimeAria: 'MyAnimeList カタログの検索結果',
      resultsSteamAria: 'Steam カタログの検索結果',
      officialSteamCover: 'Steam 公式カバー',
      chooseAction: '選択',
      emptyAnimeCatalog: 'MyAnimeList / Tenrai カタログに一致するアニメが見つかりません。',
      emptySteamCatalog: 'Steam カタログに一致するタイトルが見つかりません。',
      catalogUnavailable: '現在カタログに接続できません。',
      catalogSearchError: '検索に失敗しました',
      addManuallyPrompt: '「{query}」を手動で追加',
      autoFillTitle: '自動入力',
      autoFillAnimeHint: 'アニメ名を入力すると MyAnimeList の公式アート、制作会社、話数、あらすじを Tenrai 経由で取り込みます。',
      autoFillGameHint: 'ゲーム名を入力すると高解像度カバー、開発元、ジャンル、あらすじを取り込みます。',
      filledFromSteam: 'Steam カタログからカバーと詳細を入力しました',
      filledFromMal: 'MyAnimeList からカバーと詳細を入力しました',
      changeSelection: '変更',
      newGameFallback: '新しいゲーム',
      newAnimeFallback: '新しいアニメ',
      titleLabelGame: 'ゲームタイトル',
      titleLabelAnime: 'アニメタイトル',
      titlePlaceholderGame: '例: Metaphor: ReFantazio',
      titlePlaceholderAnime: '例: 葬送のフリーレン',
      developerLabelGame: 'スタジオ / 開発元',
      developerLabelAnime: '制作スタジオ',
      developerPlaceholderGame: '例: Atlus',
      developerPlaceholderAnime: '例: Madhouse',
      inYourLibrary: 'ライブラリ内',
      statusLabel: 'ステータス',
      platformLabelGame: 'プラットフォーム',
      platformLabelAnime: 'サービス / プラットフォーム',
      genreLabel: 'ジャンル',
      starsAria: '{count}つ星',
      favoriteLabel: 'お気に入り',
      moreDetailsTitle: '詳細とメモ',
      moreDetailsFilled: '発売年、プレイ時間、カスタムカバー、あらすじ、メモ',
      moreDetailsOptional: '任意 · 発売年、時間、カバー、個人メモ',
      releaseYearLabel: 'リリース年',
      episodesWatchedLabel: '視聴話数',
      totalEpisodesLabel: '全話数',
      hoursPlayedLabel: 'プレイ時間',
      coverUrlLabel: 'カバー URL またはエディトリアルスリーブ',
      chooseCoverAria: '{label} を選択',
      summaryLabel: '短いあらすじ',
      summaryPlaceholderGame: 'ゲームの世界観や特徴を一文で',
      summaryPlaceholderAnime: '作品のあらすじや雰囲気を一文で',
      notesLabel: '個人メモ',
      notesPlaceholder: '感想、ビルド、目標、現在の進行状況…',
      cancel: 'キャンセル',
      backToDetails: '詳細に戻る',
      fillManually: '手動で入力',
      saving: '保存中…',
      saveChanges: '変更を保存',
      addGameAction: 'ゲームを追加',
      addAnimeAction: 'アニメを追加',
      saveErrorFallback: 'タイトルを保存できませんでした。',
    },
    importExport: {
      dialogTitle: 'ライブラリのインポート / エクスポート',
      dialogDescription: 'Playnite、Steam、MyAnimeList、AniList から取り込むか、JSON / CSV でバックアップします。',
      transferModeAria: '転送モード',
      tabImport: 'インポート',
      tabExport: 'エクスポート',
      sourceFile: 'ファイル (JSON/CSV)',
      sourceEditor: 'JSON/CSV エディター',
      sourceSteam: 'Steam',
      sourceMal: 'MyAnimeList',
      sourceAniList: 'AniList',
      unitGameSingular: '件のゲーム',
      unitGamePlural: '件のゲーム',
      unitAnimeSingular: '件のアニメ',
      unitAnimePlural: '件のアニメ',
      unitTitleSingular: '件のタイトル',
      unitTitlePlural: '件のタイトル',
      fileDropTitle: 'クリックして選択、または .json / .csv ファイルをドロップ',
      fileDropSubtitle: 'REPLAY、Playnite (JSON/CSV)、Epic/Heroic、スプレッドシートに対応',
      orEditInApp: 'またはアプリ内で JSON / CSV を直接貼り付け・編集',
      fileTooLarge: 'ファイルサイズが上限の 2 MB を超えています。',
      fileReadError: 'ファイルを読み込めませんでした。',
      editorFormatAria: 'エディター形式',
      loadLibrary: 'ライブラリを読み込む',
      sampleTemplate: 'サンプル',
      formatJson: 'JSON を整形',
      copyTextAria: 'テキストをコピー',
      clearEditorAria: 'エディターをクリア',
      editorTextareaAria: '統合 JSON / CSV エディター',
      editorPlaceholder: 'JSON（REPLAY、Playnite、Heroic）またはヘッダー付き CSV（Title, Platform, Status, HoursPlayed…）を貼り付け…',
      editorFormatJsonError: '有効な JSON が入力されている場合のみ整形できます。',
      editorParseError: '入力テキストを解析できませんでした。',
      editorInvalidFormat: 'JSON または CSV の形式が無効です。',
      editorAutoReady: 'JSON と CSV の自動判定が有効です。',
      editorLinesShort: '行',
      newCountLabel: '新規',
      existingCountLabel: '登録済み',
      updateDuplicatesInline: '既存タイトルの時間・話数を更新する',
      previewButton: 'プレビュー',
      saving: '保存中…',
      importAndSave: 'インポートして保存',
      steamLabel: 'SteamID64、カスタム URL 名、またはプロフィールリンク',
      steamPlaceholder: '例: steamcommunity.com/id/your_profile',
      steamHint: 'Steam のプライバシー設定で「ゲームの詳細」が公開になっている必要があります。',
      steamFetchError: 'この Steam プロフィールからゲームを読み込めませんでした。',
      steamProfileLabel: 'Steam プロフィール（{count}件のゲームを検出）',
      steamGenericError: 'Steam への問い合わせ中にエラーが発生しました。',
      anilistLabel: 'AniList ユーザー名',
      malLabel: 'MyAnimeList ユーザー名',
      anilistPlaceholder: '例: your_anilist_username',
      malPlaceholder: '例: your_mal_username',
      anilistHint: 'AniList の公開 API からカバー、あらすじ、視聴話数、スコアを直接取り込みます。',
      malHint: 'MyAnimeList の公開リストから高解像度カバーと話数進捗を取り込みます。',
      animeFetchError: 'この {provider} アカウントからアニメを読み込めませんでした。',
      animeGenericError: 'アニメアカウントの取得中にエラーが発生しました。',
      animePreviewLabel: '{provider}（{count}件のアニメを検出）',
      searchButton: '取得',
      previewSummary: '新規 {fresh}件 · 登録済み {duplicates}件',
      additionalItems: '他 {count} {unit}',
      updateDuplicatesPreview: '既存の {count} {unit} の{metric}を更新する',
      metricEpisodes: '視聴話数',
      metricHours: 'プレイ時間',
      cancel: 'キャンセル',
      importingCount: '{count} {unit} をインポート中…',
      importCount: '{count} {unit} をインポート',
      importedSingular: '{count} {unit} をインポート',
      importedPlural: '{count} {unit} をインポート',
      updatedSingular: '{count} {unit} を更新',
      updatedPlural: '{count} {unit} を更新',
      joinAnd: '、',
      importSuccess: '{summary} しました。',
      allAlreadyInLibrary: 'このリストの {unit} はすべてライブラリに登録済みです。',
      importFailed: '{unit} のインポートに失敗しました。',
      exportJsonTitle: '完全バックアップ (.json)',
      exportJsonDesc: 'メモ、プレイ日記、目標、評価、カバー画像を含みます（{count} タイトル）。',
      downloadJson: 'JSON をダウンロード',
      openInEditor: 'エディターで開く',
      exportCsvTitle: 'スプレッドシート (.csv)',
      exportCsvDesc: 'Apple Numbers、Excel、Notion、Playnite に対応する汎用形式です。',
      downloadCsv: 'CSV をダウンロード',
      apiEndpointTitle: '認証済みエクスポートエンドポイント',
      copied: 'コピー済み',
      copyUrl: 'URL をコピー',
      apiSignedInHint: 'アカウント接続済み：JSON ダウンロードはこのエンドポイントを直接使用します。',
      apiSignedOutHint: 'Google アカウントでログインするとクラウド同期および Bearer トークン経由でこのエンドポイントを利用できます。',
    },
    batch: {
      barAria: '一括選択アクション',
      selectButton: '選択',
      cancelSelect: 'キャンセル',
      selectedCount: '{count} 件選択中',
      selectAll: 'すべて選択',
      status: 'ステータス',
      favorite: 'お気に入り',
      addToList: 'リストに追加',
      delete: '削除',
      done: '完了',
      newListAction: '新しいリスト…',
      updatedStatus: '{count} 件のステータスを更新しました。',
      updatedFavorites: '{count} 件をお気に入りに追加しました。',
      addedToList: '{count} 件を「{name}」に追加しました。',
      deletedItems: '{count} 件を削除しました。',
    },
    customLists: {
      sectionTitle: 'リスト',
      newListAria: '新しいリストを作成',
      placeholder: 'リスト名…',
      create: '作成',
      rename: '名前を変更',
      deleteList: 'リストを削除',
      addToListSub: 'リストに追加',
      emptyHint: '「名作」「週末に見る」など自由なリストを作成できます。',
      listEmptyTitle: 'このリストは空です',
      listEmptyDescription: 'ライブラリから既存の作品を選ぶか、右クリック・選択モードで追加できます。',
      createdToast: 'リスト「{name}」を作成しました。',
      removedToast: 'リスト「{name}」を削除しました。',
      addTitlesButton: 'ライブラリから追加',
      pickerTitle: '「{name}」に追加',
      pickerSubtitle: 'ライブラリにある作品を選んでこのリストに追加できます。',
      pickerSearchPlaceholder: 'ライブラリを検索…',
      pickerAllFilter: 'すべて',
      pickerInListFilter: '登録済み ({count})',
      pickerCount: '{count} 件登録済み',
      pickerDone: '完了',
      pickerEmptyLibrary: '一致する作品がライブラリにありません。',
    },
    activeFilters: {
      clearAll: 'すべてクリア',
      searchLabel: '検索',
      listLabel: 'リスト',
      removeFilter: 'フィルター「{label}」を解除',
    },
    quickSync: {
      buttonLabel: 'クイック同期',
      syncing: '同期中…',
      title: '同期（MyAnimeList / AniList）',
      subtitle: 'カバー・壁紙・個人メモを上書きせず、話数・ステータス・評価・実際の完了日を更新します。',
      providerLabel: 'サービス',
      usernamePlaceholder: 'ユーザー名を入力…',
      syncNow: '今すぐ同期',
      upToDate: 'ライブラリはすでに最新です。',
      summaryToast: '同期完了：{updated} 件更新、{added} 件追加。',
      errorToast: '同期できませんでした。ユーザー名と接続を確認してください。',
      malConnectButton: 'MyAnimeList に接続',
      malConnecting: 'MyAnimeList に接続中…',
      malConnectedAs: '{username} として接続中',
      malDisconnect: '接続解除',
      malSyncOAuthButton: 'リストと実際の完了日を同期',
      malOAuthDescription: 'MyAnimeList の OAuth 認証で実際の完了日を取り込み、年間目標を正確に記録します。',
      malSetupHint: 'Settings > Secrets に MAL_CLIENT_ID を設定し、MAL API アプリにコールバック URL を登録してください。',
      malPopupBlocked: 'MyAnimeList でログインするにはポップアップを許可してください。',
      malDatesSyncedToast: '{dated} 件の完了日を同期 · {updated} 件更新 · {added} 件追加。',
    },
    annualGoals: {
      title: '{year}年の目標',
      editGoal: '目標を編集',
      saveGoal: '保存',
      animeGoalLabel: 'アニメ',
      gamesGoalLabel: 'ゲーム',
      completedOf: '{done} / {target}',
      monthlyTimeline: '月別の完了数',
      noCompletionsYet: '{year}年の日付付き完了記録はまだありません。',
      undatedNotice: '完了済みアニメ {count} 件に実際の完了日が未設定です。',
      connectMalForDates: 'MyAnimeList を接続して完了日を取得',
      syncMalDatesNow: 'MyAnimeList の完了日を同期',
      yearLabel: '年',
    },
    pwa: {
      installApp: 'REPLAY アプリをインストール…',
      installHintIosTitle: 'デバイスに REPLAY をインストール',
      installHintIosStep1: 'Safari の共有ボタンをタップします。',
      installHintIosStep2: '「ホーム画面に追加」を選択します。',
      installGotIt: '閉じる',
      offlineBadge: 'オフライン',
      offlineDescription: 'キャッシュ済みライブラリを表示中',
    },
    pgSync: {
      ariaLabel: 'PostgreSQL 同期ステータス',
      title: 'PostgreSQL 同期',
      syncedBadge: '同期済み',
      localBadge: 'ローカル',
      syncingBadge: '同期中…',
      offlineBadge: 'オフライン',
      queuedBadge: '{count}件待機',
      errorBadge: '同期エラー ({count})',
      syncedDescription: 'PostgreSQL に接続済みです。すべての変更が保存されています。',
      localDescription: '変更はこのデバイスにローカル保存されます。ログインすると PostgreSQL と同期できます。',
      syncingDescription: 'オフラインキューの変更を PostgreSQL に反映しています…',
      offlineDescription: 'オフライン中です。新しい変更は自動でキューに追加されます。',
      offlineWithQueueDescription: 'オフライン中。再接続後に {count} 件の変更を同期します。',
      queuedDescription: 'PostgreSQL への同期待ちの変更が {count} 件あります。',
      errorDescription: 'PostgreSQL に接続できませんでした。変更は安全にキューに保持されています。',
      pendingChangesLabel: 'オフラインキュー',
      lastSyncedLabel: '最終同期',
      neverSynced: '未同期',
      syncNowButton: '今すぐ同期',
      retrySyncButton: '再試行',
      signInToSyncButton: 'ログインして PostgreSQL 同期を有効化',
      clearQueueButton: 'キューをクリア',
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
      drive: 'No Drive',
      playing: 'Jogando',
      completed: 'Zerado',
      wishlist: 'Quero jogar',
      paused: 'Pausado',
      dropped: 'Abandonado',
    },
    animeCollections: {
      all: 'Todos os animes',
      favorites: 'Favoritos',
      drive: 'No Drive',
      playing: 'Assistindo',
      completed: 'Concluído',
      wishlist: 'Quero assistir',
      paused: 'Em pausa',
      dropped: 'Abandonado',
    },
    statuses: {
      playing: { label: 'Jogando', shortLabel: 'Jogando' },
      completed: { label: 'Zerado', shortLabel: 'Zerado' },
      wishlist: { label: 'Quero jogar', shortLabel: 'Na fila' },
      paused: { label: 'Pausado', shortLabel: 'Pausado' },
      dropped: { label: 'Abandonado', shortLabel: 'Abandonado' },
    },
    animeStatuses: {
      playing: { label: 'Assistindo', shortLabel: 'Assistindo' },
      completed: { label: 'Concluído', shortLabel: 'Concluído' },
      wishlist: { label: 'Quero assistir', shortLabel: 'Na lista' },
      paused: { label: 'Em pausa', shortLabel: 'Em pausa' },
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
      Fantasia: 'Fantasia',
      'Ficção Científica': 'Ficção Científica',
      Drama: 'Drama',
      'Slice of Life': 'Slice of Life',
      Comédia: 'Comédia',
    },
    sort: {
      updated: 'Recentes',
      title: 'Título (A–Z)',
      mal_score: 'Nota do MAL',
      rating: 'Melhor avaliação',
      hours: 'Mais horas jogadas',
      year: 'Ano de lançamento',
    },
    animeSort: {
      updated: 'Recentes',
      title: 'Título (A–Z)',
      mal_score: 'Nota do MAL',
      rating: 'Sua avaliação',
      hours: 'Mais episódios',
      year: 'Ano de exibição',
    },
    media: {
      switcherAria: 'Categoria da biblioteca',
      games: 'Jogos',
      anime: 'Animes',
      animeUnitSingular: 'anime',
      animeUnitPlural: 'animes',
      episodesShort: 'ep',
      episodesProgress: '{watched} / {total} ep',
      episodeCountLabel: 'Episódios assistidos',
      decreaseEpisode: 'Diminuir 1 episódio',
      increaseEpisode: 'Adicionar 1 episódio',
      addOneEpisode: 'Registrar +1 episódio',
      newAnime: 'Novo anime',
      addAnime: 'Adicionar anime',
      addNewAnime: 'Adicionar novo anime',
      newAnimeInCollection: 'Novo anime em “{label}”',
      searchAnimePlaceholder: 'Buscar animes…',
      emptyAnimeTitle: 'Nenhum anime encontrado',
      emptyAnimeDescription:
        'Adicione títulos pela busca Tenrai / MyAnimeList ou importe sua lista do MAL e AniList.',
      animeListAria: 'Lista de animes',
      studioLabel: 'Estúdio',
      serviceLabel: 'Serviço',
      filterService: 'Filtrar por serviço',
      sortAnime: 'Ordenar animes',
      tableEpisodes: 'Episódios',
      contextAddNewAnime: 'Novo anime',
      deleteAnime: 'Excluir anime',
      moreAnimeOptions: 'Mais opções do anime',
      animeStatusAria: 'Status do anime',
      animeNotesTextareaAria: 'Notas pessoais sobre o anime',
      viewOnMal: 'Ver no MyAnimeList',
    },
    profile: {
      viewProfile: 'Ver perfil',
      drawerTitle: 'Perfil',
      drawerAria: 'Painel de perfil do colecionador',
      closeProfile: 'Fechar perfil',
      localCollector: 'Coleção local',
      syncedAccount: 'Sincronizado na nuvem',
      overviewSection: 'Resumo da biblioteca',
      gamesStat: 'Jogos',
      animeStat: 'Animes',
      hoursLogged: 'Horas jogadas',
      episodesWatched: 'Episódios vistos',
      completedLabel: 'Concluídos',
      favoritesLabel: 'Favoritos',
      averageRating: 'Nota média',
      trophiesUnlocked: 'Conquistas',
      highlightsSection: 'Destaques',
      topPlatform: 'Principal plataforma',
      topGenre: 'Gênero favorito',
      recentFavorites: 'Favoritos em destaque',
      noFavoritesYet: 'Favorite jogos ou animes para destacá-los no seu perfil.',
      quickActionsSection: 'Ações rápidas',
    },
    toolbar: {
      viewModeGroup: 'Modo de exibição',
      gridView: 'Visualização em grade',
      listView: 'Visualização em lista',
      searchPlaceholder: 'Buscar jogos…',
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
      showingCount: 'Mostrando {shown} de {total}',
      loadMore: 'Carregar mais',
      skipToContent: 'Ir para o conteúdo principal',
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
      animeDiaryPlaceholder: 'Registre um episódio marcante, arco favorito ou progresso...',
      diaryInputAria: 'Registrar nova sessão',
      sessionDurationAria: 'Duração da sessão em horas',
      hoursAddedHint: 'h somadas ao tempo total',
      logSession: 'Registrar',
      noSessionsYet: 'Nenhuma sessão registrada ainda. Guarde aqui momentos marcantes da sua jornada.',
      animeNoSessionsYet: 'Nenhuma sessão registrada ainda. Guarde aqui episódios e momentos marcantes.',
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
      animeNotesPlaceholder: 'Registre impressões, personagens favoritos, trilha sonora ou lembretes de onde parou...',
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
      animeSectionTitle: 'Tempo assistido por serviço',
      subtitle: 'Total de horas da sua biblioteca distribuído por plataforma',
      animeSubtitle: 'Total estimado de horas assistidas distribuído por serviço',
      totalAcrossLibrary: '{hours}h no total',
      currentPlatformBadge: 'Plataforma deste jogo',
      animeCurrentBadge: 'Serviço deste anime',
      hoursLabel: 'horas jogadas',
      animeHoursLabel: 'horas assistidas',
      gamesInPlatform: '{count} {unit}',
      emptyState: 'Registre horas nos seus jogos para comparar o tempo por plataforma.',
      animeEmptyState: 'Registre episódios assistidos para comparar o tempo por serviço.',
    },
    animeInsights: {
      progressTitle: 'Progresso dos episódios',
      progressSummary: '{watched} / {total} ep · {percent}%',
      completedSummary: 'Concluído · {total} ep',
      watchedOnlySummary: '{watched} ep assistidos',
      episodeGridHint: 'Clique em um episódio para atualizar seu progresso',
      episodeTrackAria: 'Seletor interativo de episódios',
      episodeTileAria: 'Episódio {episode}',
      nextUpEpisode: 'Próximo: Episódio {next}',
      markNextEpisode: 'Ep {next}',
      markAllComplete: 'Concluir tudo',
      ongoingHint: 'Acompanhe os episódios conforme assiste',
      watchedTimeLabel: 'Tempo assistido',
      remainingTimeLabel: 'Restante',
      runtimeLabel: 'Duração total',
      doneValue: 'Concluído',
      allEpisodesWatched: 'Todos os episódios assistidos',
      totalUnknown: 'Total de episódios indefinido',
      episodesCountCaption: '{count} ep registrados',
      remainingEpisodesCaption: '{count} ep restantes',
      perEpisodeCaption: '{minutes} min / ep',
      castTitle: 'Personagens principais',
      castHint: 'Clique para ver detalhes',
      viewCharacterAria: 'Ver detalhes de {name}',
      roleMain: 'Principal',
      roleSupporting: 'Coadjuvante',
      characterAlsoKnownAs: 'Também conhecido como',
      characterBioTitle: 'Biografia',
      characterNoBio: 'Nenhuma biografia disponível no AniList ainda.',
      characterShowSpoilers: 'Mostrar spoilers ({count})',
      characterHideSpoilers: 'Ocultar spoilers',
      characterSpoilerNotice: 'Spoilers da história ocultos por padrão',
      characterAgeLabel: 'Idade',
      characterGenderLabel: 'Gênero',
      characterBirthdayLabel: 'Aniversário',
      characterBloodTypeLabel: 'Tipo sanguíneo',
      characterFavouritesLabel: 'Favoritos no AniList',
      characterVoiceActorTitle: 'Dublador original',
      characterJapaneseVoice: 'Voz em japonês',
      characterViewOnAniList: 'Ver no AniList',
      characterPrev: 'Personagem anterior',
      characterNext: 'Próximo personagem',
      characterZoomPortraitAria: 'Ampliar foto de {name}',
      characterClosePortraitAria: 'Fechar visualização da foto',
      nativeTitleLabel: 'Título original',
      seasonLabel: 'Temporada',
      formatLabel: 'Formato',
      sourceLabel: 'Origem',
      durationLabel: 'Duração por ep',
      seasons: {
        WINTER: 'Inverno',
        SPRING: 'Primavera',
        SUMMER: 'Verão',
        FALL: 'Outono',
      },
      formats: {
        TV: 'Série de TV',
        TV_SHORT: 'Curta de TV',
        MOVIE: 'Filme',
        OVA: 'OVA',
        ONA: 'ONA',
        SPECIAL: 'Especial',
      },
      sources: {
        MANGA: 'Mangá',
        LIGHT_NOVEL: 'Light Novel',
        ORIGINAL: 'Original',
        VISUAL_NOVEL: 'Visual Novel',
        VIDEO_GAME: 'Jogo',
        NOVEL: 'Romance',
      },
    },
    driveWatch: {
      watchButton: 'Assistir',
      watchEpisodeButton: 'Assistir · Ep {episode}',
      linkedToDriveCaption: 'Google Drive · {name}',
      modalTitle: 'Assistir {title}',
      pickerSubtitle: 'Vincule uma pasta ou arquivo de vídeo do seu Google Drive.',
      playerSubtitle: 'Reproduzindo direto da sua pasta vinculada no Google Drive.',
      connectHeading: 'Conectar ao Google Drive',
      connectDescription:
        'Localize suas pastas de animes e reproduza seus episódios direto do Google Drive sem sair do REPLAY.',
      signInWithGoogle: 'Entrar com o Google',
      readOnlyNotice:
        'Acesso somente leitura — o REPLAY nunca edita, move ou apaga seus arquivos do Google Drive.',
      readOnlyShort: 'Acesso somente leitura ao Google Drive',
      connectCancelled: 'Login com o Google cancelado.',
      connectError: 'Não foi possível conectar ao Google Drive agora.',
      sessionExpired: 'Sua sessão do Google Drive expirou. Entre novamente para continuar.',
      loadError: 'Não foi possível carregar arquivos do Google Drive.',
      searchPlaceholder: 'Buscar pastas ou vídeos no Google Drive…',
      searchButton: 'Buscar',
      allDrive: 'Todo o Drive',
      myDrive: 'Meu Drive',
      searchingDrive: 'Buscando no Google Drive…',
      emptyResults: 'Nenhuma pasta ou vídeo encontrado',
      emptyResultsHint:
        'Tente outro termo ou clique em "Todo o Drive" para navegar manualmente.',
      folderLabel: 'Pasta',
      videoLabel: 'Vídeo',
      linkFolder: 'Vincular pasta',
      watchNow: 'Assistir',
      loadingEpisodes: 'Carregando episódios do Google Drive…',
      noVideosInFolder: 'Nenhum vídeo encontrado nesta pasta',
      noVideosInFolderHint:
        'Escolha outra pasta ou selecione um arquivo de vídeo diretamente.',
      episodesInFolder: 'Episódios na pasta',
      markEpisodeWatched: 'Marcar Ep {episode} como assistido',
      openInDrive: 'Abrir no Drive',
      changeSource: 'Trocar pasta ou vídeo',
      unlinkSource: 'Desvincular',
      backToPlayer: 'Voltar ao player',
      refreshFolder: 'Atualizar',
      orDivider: 'ou abrir vídeo local',
      openLocalVideo: 'Abrir vídeos locais',
      openLocalVideoHint: 'Reproduza episódios MP4 ou WebM direto no player cinema',
      localSourceLabel: 'Arquivo local',
    },
    cinemaPlayer: {
      closePlayer: 'Sair do player',
      play: 'Reproduzir',
      pause: 'Pausar',
      rewind10: 'Voltar 10 segundos',
      forward10: 'Avançar 10 segundos',
      skipIntro: 'Pular abertura',
      mute: 'Silenciar',
      unmute: 'Ativar som',
      volumeAria: 'Volume',
      timelineAria: 'Linha do tempo',
      playbackSpeed: 'Velocidade',
      speedOptionNormal: 'Normal',
      episodesButton: 'Episódios',
      episodesDrawerTitle: 'Episódios',
      nextEpisode: 'Próximo episódio',
      upNextLabel: 'A seguir',
      upNextCountdown: 'Começando em {seconds}s',
      playNextNow: 'Assistir agora',
      cancelAutoPlay: 'Cancelar',
      enterFullscreen: 'Tela cheia',
      exitFullscreen: 'Sair da tela cheia',
      pictureInPicture: 'Picture-in-Picture',
      directStreamBadge: 'Stream Cinema',
      transcodeBadge: 'Stream Cinema (Conversão ao vivo)',
      cloudPlayerBadge: 'Drive Cloud',
      switchToCloudPlayer: 'Player Drive Cloud',
      switchToDirectPlayer: 'Player Cinema OSD',
      transcodingHint: 'Otimizando formato do vídeo para o player integrado…',
      streamFallbackHint: 'Formato incompatível com reprodução direta — alternado para o player Drive Cloud.',
      buffering: 'Carregando…',
      markedWatched: 'Ep {episode} assistido',
      shortcutsCaption: 'Espaço reproduzir · ←/→ avançar · C legendas · S pular abertura · F tela cheia',
      localModeBadge: 'Vídeo local',
      rewindSeconds: 'Voltar {seconds} segundos',
      forwardSeconds: 'Avançar {seconds} segundos',
      settingsButton: 'Configurações',
      settingsTitle: 'Configurações de reprodução',
      settingsBack: 'Voltar',
      autoplayNext: 'Reprodução automática',
      audioTrack: 'Áudio',
      audioDefault: 'Padrão',
      audioUnavailable: 'Faixa de áudio única',
      subtitles: 'Legendas / CC',
      subtitlesOff: 'Desativadas',
      subtitlesUnavailable: 'Nenhuma legenda embutida',
      loadSubtitleFile: 'Carregar arquivo .srt / .vtt…',
      subtitleLoaded: 'Legendas: {label}',
      subtitleSize: 'Tamanho da legenda',
      subtitleSizeSmall: 'Pequena',
      subtitleSizeMedium: 'Média',
      subtitleSizeLarge: 'Grande',
      seekInterval: 'Intervalo de avanço',
      streamMode: 'Modo de reprodução',
      resumedFrom: 'Retomado de {time}',
      restartEpisode: 'Reiniciar',
      on: 'Ativado',
      off: 'Desativado',
      bitmapSubtitleNote:
        'Legendas em imagem (PGS/VobSub) não podem ser exibidas em WebVTT — carregue um arquivo .srt ou .vtt externo abaixo.',
      subtitleStyle: 'Estilo da legenda',
      subtitleStyleShadow: 'Cinema',
      subtitleStyleGlass: 'Vidro',
      subtitleStyleHighContrast: 'Contraste',
      subtitleOffset: 'Sincronia da legenda',
      subtitleOffsetReset: 'Zerar',
      fitOriginal: 'Ajustar à tela',
      fitFill: 'Preencher tela',
      shortcutsTitle: 'Atalhos de teclado',
      shortcutsHintHoldSpeed: 'Segure no vídeo para acelerar 2×',
      holdSpeedActive: 'Velocidade 2×',
      remainingTimeLeft: 'Restam {time}',
      playbackErrorTitle: 'Não foi possível reproduzir este vídeo',
      playbackErrorSubtitle:
        'A conexão foi interrompida ou o codec não é suportado diretamente pelo navegador.',
      retryPlayback: 'Tentar novamente',
      tryLiveTranscode: 'Conversão ao vivo',
    },
    mobile: {
      tabLibrary: 'Biblioteca',
      tabPlaying: 'Jogando',
      tabFavorites: 'Favoritos',
      tabCompleted: 'Zerado',
      tabWishlist: 'Na fila',
    },
    animeMobile: {
      tabLibrary: 'Biblioteca',
      tabPlaying: 'Assistindo',
      tabFavorites: 'Favoritos',
      tabCompleted: 'Concluído',
      tabWishlist: 'Na lista',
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
    gameForm: {
      titleEditAnime: 'Editar anime',
      titleEditGame: 'Editar jogo',
      titleAddAnime: 'Adicionar anime',
      titleAddGame: 'Adicionar à biblioteca',
      descEdit: 'Atualize status, capa ou informações pessoais deste título.',
      descSearchAnime: 'Busque capas, sinopses e episódios via Tenrai / MyAnimeList.',
      descSearchGame: 'Encontre a capa oficial e os dados no catálogo Steam.',
      descDetails: 'Revise os detalhes essenciais antes de salvar na sua coleção.',
      modeTablistAria: 'Modo de cadastro',
      tabSearchCover: 'Buscar capa',
      tabSearchAnime: 'Buscar no MAL (Tenrai)',
      tabSearchSteam: 'Buscar na Steam',
      tabDetailsEdit: 'Detalhes',
      tabDetailsNew: 'Manual / Detalhes',
      searchAnimePlaceholder: 'Buscar anime (ex: Frieren, Steins;Gate, Vinland Saga)',
      searchGamePlaceholder: 'Buscar título (ex: Elden Ring, Hades, Portal 2)',
      searchAnimeAria: 'Buscar capa e dados no catálogo MyAnimeList via Tenrai',
      searchGameAria: 'Buscar capa e dados no catálogo Steam',
      clearSearchAria: 'Limpar busca do catálogo',
      resultsAnimeAria: 'Resultados do catálogo MyAnimeList',
      resultsSteamAria: 'Resultados do catálogo Steam',
      officialSteamCover: 'Capa oficial Steam',
      chooseAction: 'Escolher',
      emptyAnimeCatalog: 'Nenhum anime encontrado no catálogo MyAnimeList / Tenrai.',
      emptySteamCatalog: 'Nenhum título encontrado no catálogo Steam.',
      catalogUnavailable: 'Não foi possível consultar o catálogo agora.',
      catalogSearchError: 'Falha na busca',
      addManuallyPrompt: 'Cadastrar “{query}” manualmente',
      autoFillTitle: 'Preenchimento automático',
      autoFillAnimeHint: 'Digite o nome de qualquer anime para importar capa oficial do MyAnimeList, estúdio, episódios e sinopse via Tenrai.',
      autoFillGameHint: 'Digite o nome de qualquer jogo para importar capa em alta resolução, estúdio, gênero e sinopse.',
      filledFromSteam: 'Capa e dados preenchidos pelo catálogo Steam',
      filledFromMal: 'Capa e dados preenchidos pelo MyAnimeList',
      changeSelection: 'Trocar',
      newGameFallback: 'Novo jogo',
      newAnimeFallback: 'Novo anime',
      titleLabelGame: 'Título do jogo',
      titleLabelAnime: 'Título do anime',
      titlePlaceholderGame: 'Ex: Metaphor: ReFantazio',
      titlePlaceholderAnime: 'Ex: Sousou no Frieren',
      developerLabelGame: 'Estúdio / Desenvolvedora',
      developerLabelAnime: 'Estúdio de animação',
      developerPlaceholderGame: 'Ex: Atlus',
      developerPlaceholderAnime: 'Ex: Madhouse',
      inYourLibrary: 'Na sua biblioteca',
      statusLabel: 'Status',
      platformLabelGame: 'Plataforma',
      platformLabelAnime: 'Serviço / Plataforma',
      genreLabel: 'Gênero',
      starsAria: '{count} estrelas',
      favoriteLabel: 'Favorito',
      moreDetailsTitle: 'Mais detalhes e notas',
      moreDetailsFilled: 'Ano, horas, capa personalizada, resumo e notas',
      moreDetailsOptional: 'Opcional · Ano, horas, capa e notas pessoais',
      releaseYearLabel: 'Ano de lançamento',
      episodesWatchedLabel: 'Eps. vistos',
      totalEpisodesLabel: 'Total eps.',
      hoursPlayedLabel: 'Horas jogadas',
      coverUrlLabel: 'URL da capa ou capa editorial',
      chooseCoverAria: 'Escolher {label}',
      summaryLabel: 'Resumo breve',
      summaryPlaceholderGame: 'Uma frase sobre o universo ou estilo do jogo',
      summaryPlaceholderAnime: 'Uma frase sobre a premissa ou clima do anime',
      notesLabel: 'Notas pessoais',
      notesPlaceholder: 'Impressões, builds, objetivos ou progresso atual…',
      cancel: 'Cancelar',
      backToDetails: 'Voltar aos detalhes',
      fillManually: 'Preencher manualmente',
      saving: 'Salvando…',
      saveChanges: 'Salvar alterações',
      addGameAction: 'Adicionar jogo',
      addAnimeAction: 'Adicionar anime',
      saveErrorFallback: 'Não foi possível salvar este título.',
    },
    importExport: {
      dialogTitle: 'Importar e exportar biblioteca',
      dialogDescription: 'Traga sua coleção do Playnite, Steam, MyAnimeList, AniList ou faça backup em JSON e CSV.',
      transferModeAria: 'Modo de transferência',
      tabImport: 'Importar',
      tabExport: 'Exportar',
      sourceFile: 'Arquivo (JSON/CSV)',
      sourceEditor: 'Editor JSON/CSV',
      sourceSteam: 'Steam',
      sourceMal: 'MyAnimeList',
      sourceAniList: 'AniList',
      unitGameSingular: 'jogo',
      unitGamePlural: 'jogos',
      unitAnimeSingular: 'anime',
      unitAnimePlural: 'animes',
      unitTitleSingular: 'título',
      unitTitlePlural: 'títulos',
      fileDropTitle: 'Clique para selecionar ou arraste um arquivo .json ou .csv',
      fileDropSubtitle: 'Compatível com REPLAY, Playnite (JSON/CSV), Epic/Heroic e planilhas',
      orEditInApp: 'Ou colar / editar JSON e CSV direto no app',
      fileTooLarge: 'O arquivo excede o limite de 2 MB.',
      fileReadError: 'Não foi possível ler o arquivo.',
      editorFormatAria: 'Formato do editor',
      loadLibrary: 'Carregar biblioteca',
      sampleTemplate: 'Exemplo',
      formatJson: 'Formatar JSON',
      copyTextAria: 'Copiar texto',
      clearEditorAria: 'Limpar editor',
      editorTextareaAria: 'Editor integrado de JSON e CSV',
      editorPlaceholder: 'Cole aqui seu JSON (REPLAY, Playnite, Heroic) ou CSV com cabeçalho (Title, Platform, Status, HoursPlayed…)…',
      editorFormatJsonError: 'Só é possível formatar quando o texto for um JSON válido.',
      editorParseError: 'Não foi possível ler o texto informado.',
      editorInvalidFormat: 'Formato JSON ou CSV inválido.',
      editorAutoReady: 'Detecção automática de JSON e CSV pronta.',
      editorLinesShort: 'ln',
      newCountLabel: 'novos',
      existingCountLabel: 'já na biblioteca',
      updateDuplicatesInline: 'Atualizar horas/episódios de títulos duplicados',
      previewButton: 'Pré-visualizar',
      saving: 'Salvando…',
      importAndSave: 'Importar e salvar',
      steamLabel: 'SteamID64, nome personalizado ou link do perfil',
      steamPlaceholder: 'Ex: steamcommunity.com/id/seu_perfil',
      steamHint: 'O perfil Steam precisa estar com “Detalhes dos jogos” definido como Público nas configurações de privacidade.',
      steamFetchError: 'Não foi possível carregar jogos deste perfil Steam.',
      steamProfileLabel: 'Perfil Steam ({count} jogos encontrados)',
      steamGenericError: 'Erro ao consultar a Steam.',
      anilistLabel: 'Nome de usuário do AniList',
      malLabel: 'Nome de usuário do MyAnimeList',
      anilistPlaceholder: 'Ex: seu_usuario_anilist',
      malPlaceholder: 'Ex: seu_usuario_mal',
      anilistHint: 'Importa capas, sinopses, episódios assistidos e notas diretamente da API pública do AniList.',
      malHint: 'Importa sua lista pública do MyAnimeList com capas em alta resolução e progresso de episódios.',
      animeFetchError: 'Não foi possível carregar animes desta conta {provider}.',
      animeGenericError: 'Erro ao consultar conta de anime.',
      animePreviewLabel: '{provider} ({count} animes encontrados)',
      searchButton: 'Buscar',
      previewSummary: '{fresh} novos · {duplicates} já na biblioteca',
      additionalItems: '+ {count} {unit} adicionais',
      updateDuplicatesPreview: 'Atualizar {metric} dos {count} {unit} já existentes',
      metricEpisodes: 'episódios assistidos',
      metricHours: 'horas jogadas',
      cancel: 'Cancelar',
      importingCount: 'Importando {count} {unit}…',
      importCount: 'Importar {count} {unit}',
      importedSingular: '{count} {unit} importado',
      importedPlural: '{count} {unit} importados',
      updatedSingular: '{count} {unit} atualizado',
      updatedPlural: '{count} {unit} atualizados',
      joinAnd: ' e ',
      importSuccess: '{summary} com sucesso.',
      allAlreadyInLibrary: 'Todos os {unit} desta lista já estavam na biblioteca.',
      importFailed: 'Falha ao importar {unit}.',
      exportJsonTitle: 'Backup completo (.json)',
      exportJsonDesc: 'Inclui notas, diário de sessões, objetivos, avaliações e capas ({count} títulos).',
      downloadJson: 'Baixar JSON',
      openInEditor: 'Abrir no editor',
      exportCsvTitle: 'Planilha (.csv)',
      exportCsvDesc: 'Formato universal compatível com Apple Numbers, Excel, Notion e Playnite.',
      downloadCsv: 'Baixar CSV',
      apiEndpointTitle: 'Endpoint autenticado de exportação',
      copied: 'Copiado',
      copyUrl: 'Copiar URL',
      apiSignedInHint: 'Sua conta está conectada: o download JSON usa diretamente este endpoint.',
      apiSignedOutHint: 'Conecte sua conta Google para sincronizar na nuvem e consultar este endpoint com token Bearer.',
    },
    batch: {
      barAria: 'Ações da seleção em lote',
      selectButton: 'Selecionar',
      cancelSelect: 'Cancelar',
      selectedCount: '{count} selecionados',
      selectAll: 'Selecionar todos',
      status: 'Status',
      favorite: 'Favoritar',
      addToList: 'Adicionar à lista',
      delete: 'Excluir',
      done: 'Concluir',
      newListAction: 'Nova lista…',
      updatedStatus: 'Status atualizado para {count} títulos.',
      updatedFavorites: '{count} títulos adicionados aos Favoritos.',
      addedToList: '{count} títulos adicionados em “{name}”.',
      deletedItems: '{count} títulos removidos.',
    },
    customLists: {
      sectionTitle: 'Listas',
      newListAria: 'Criar nova lista',
      placeholder: 'Nome da lista…',
      create: 'Criar',
      rename: 'Renomear lista',
      deleteList: 'Excluir lista',
      addToListSub: 'Adicionar à lista',
      emptyHint: 'Crie listas livres como “Obras-primas” ou “Ver no fim de semana”.',
      listEmptyTitle: 'Esta lista está vazia',
      listEmptyDescription: 'Escolha títulos que já estão na sua biblioteca, clique com o botão direito ou use o modo Selecionar.',
      createdToast: 'Lista “{name}” criada.',
      removedToast: 'Lista “{name}” excluída.',
      addTitlesButton: 'Adicionar da biblioteca',
      pickerTitle: 'Adicionar a “{name}”',
      pickerSubtitle: 'Selecione títulos que já estão na sua biblioteca para incluir nesta lista.',
      pickerSearchPlaceholder: 'Filtrar sua biblioteca…',
      pickerAllFilter: 'Todos',
      pickerInListFilter: 'Na lista ({count})',
      pickerCount: '{count} nesta lista',
      pickerDone: 'Concluir',
      pickerEmptyLibrary: 'Nenhum título encontrado na sua biblioteca.',
    },
    activeFilters: {
      clearAll: 'Limpar tudo',
      searchLabel: 'Busca',
      listLabel: 'Lista',
      removeFilter: 'Remover filtro {label}',
    },
    quickSync: {
      buttonLabel: 'Sincronizar',
      syncing: 'Sincronizando…',
      title: 'Sincronizar (MyAnimeList / AniList)',
      subtitle: 'Atualiza episódios, status, notas e datas reais de conclusão sem sobrescrever capas, wallpapers nem notas pessoais.',
      providerLabel: 'Serviço',
      usernamePlaceholder: 'Digite seu usuário…',
      syncNow: 'Sincronizar agora',
      upToDate: 'Sua biblioteca já está atualizada.',
      summaryToast: 'Sincronizado: {updated} atualizados, {added} adicionados.',
      errorToast: 'Não foi possível sincronizar agora. Verifique o usuário e a conexão.',
      malConnectButton: 'Conectar MyAnimeList',
      malConnecting: 'Conectando ao MyAnimeList…',
      malConnectedAs: 'Conectado como {username}',
      malDisconnect: 'Desconectar',
      malSyncOAuthButton: 'Sincronizar lista e datas reais',
      malOAuthDescription: 'Autentique sua conta MyAnimeList via OAuth para importar as datas reais de conclusão e preencher suas metas anuais.',
      malSetupHint: 'Configure MAL_CLIENT_ID em Settings > Secrets e adicione a URL de callback no seu app da API do MAL.',
      malPopupBlocked: 'Permita popups neste site para entrar com o MyAnimeList.',
      malDatesSyncedToast: '{dated} datas sincronizadas · {updated} atualizados · {added} adicionados.',
    },
    annualGoals: {
      title: 'Metas de {year}',
      editGoal: 'Editar metas',
      saveGoal: 'Salvar',
      animeGoalLabel: 'Animes',
      gamesGoalLabel: 'Jogos',
      completedOf: '{done} de {target}',
      monthlyTimeline: 'Concluídos por mês',
      noCompletionsYet: 'Nenhuma conclusão datada registrada em {year}.',
      undatedNotice: '{count} animes concluídos ainda estão sem data real de conclusão.',
      connectMalForDates: 'Conectar MyAnimeList para importar as datas reais',
      syncMalDatesNow: 'Sincronizar datas do MyAnimeList',
      yearLabel: 'Ano',
    },
    pwa: {
      installApp: 'Instalar app REPLAY…',
      installHintIosTitle: 'Instalar REPLAY no dispositivo',
      installHintIosStep1: 'Toque no botão Compartilhar no Safari.',
      installHintIosStep2: 'Selecione “Adicionar à Tela de Início”.',
      installGotIt: 'Entendi',
      offlineBadge: 'Modo offline',
      offlineDescription: 'Navegando na biblioteca em cache',
    },
    pgSync: {
      ariaLabel: 'Status da fila de sincronização PostgreSQL',
      title: 'Sincronização PostgreSQL',
      syncedBadge: 'Sincronizado',
      localBadge: 'Local',
      syncingBadge: 'Sincronizando…',
      offlineBadge: 'Offline',
      queuedBadge: '{count} na fila',
      errorBadge: 'Pendência ({count})',
      syncedDescription: 'Conectado ao PostgreSQL. Todas as alterações da biblioteca estão salvas.',
      localDescription: 'Alterações salvas localmente neste dispositivo. Entre para sincronizar com o PostgreSQL.',
      syncingDescription: 'Enviando alterações da fila offline para o PostgreSQL…',
      offlineDescription: 'Você está offline. Novas alterações entrarão na fila automaticamente.',
      offlineWithQueueDescription: 'Offline com {count} alteração(ões) na fila aguardando reconexão.',
      queuedDescription: '{count} alteração(ões) aguardando envio para o PostgreSQL.',
      errorDescription: 'Não foi possível alcançar o PostgreSQL. As alterações continuam protegidas na fila.',
      pendingChangesLabel: 'Fila offline',
      lastSyncedLabel: 'Última sincronização',
      neverSynced: 'Ainda não sincronizado',
      syncNowButton: 'Sincronizar agora',
      retrySyncButton: 'Tentar novamente',
      signInToSyncButton: 'Entrar para ativar sincronização PostgreSQL',
      clearQueueButton: 'Descartar fila',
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
    TRANSLATIONS[locale].genres[genre] ??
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
