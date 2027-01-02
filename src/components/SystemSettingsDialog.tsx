import { UpdateSettings } from './UpdateSettings';
import type { useAppUpdater } from '@/src/hooks/useAppUpdater';
import { resolveRovingTabIndex } from '@/src/lib/a11y-focus';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeftRight,
  Check,
  Cloud,
  Compass,
  Database,
  Eye,
  Film,
  Gift,
  Globe,
  Keyboard,
  LayoutGrid,
  Lock,
  LogIn,
  LogOut,
  Moon,
  Palette,
  RefreshCw,
  Settings,
  SlidersHorizontal,
  Sun,
  Users,
  X,
} from 'lucide-react';
import type { User } from '@firebase/auth';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/src/components/ui/dialog';
import { ProfileAvatarBadge } from '@/src/components/ProfileAvatarBadge';
import { formatPlatformShortcut } from '@/src/lib/api';
import { useI18n } from '@/src/hooks/useI18n';
import type { AppLocale } from '@/src/lib/i18n';
import { APPLE_SPRING_SNAPPY } from '@/src/lib/motion';
import type { PgSyncSnapshot } from '@/src/lib/pg-offline-queue';
import {
  APPLE_CAPTION_PRESETS,
  detectActiveCaptionPreset,
} from '@/src/lib/cinema-pro';
import {
  loadPlayerPreferences,
  savePlayerPreferences,
  SEEK_INTERVAL_OPTIONS,
  SUBTITLE_COLOR_HEX_MAP,
  SUBTITLE_COLOR_OPTIONS,
  SUBTITLE_FONT_CSS_MAP,
  SUBTITLE_FONT_OPTIONS,
  SUBTITLE_POSITION_OPTIONS,
  SUBTITLE_SIZE_OPTIONS,
  SUBTITLE_STYLE_OPTIONS,
  type PlayerPreferences,
  type SubtitleBottomPosition,
  type SubtitleFontFamily,
  type SubtitleFontSize,
  type SubtitleTextColor,
  type SubtitleVisualStyle,
} from '@/src/lib/player-prefs';
import { PLAYBACK_SPEEDS, type PlaybackSpeed } from '@/src/lib/player-utils';
import type { UserProfile } from '@/src/lib/profiles';
import type { GridDensity, UiPreferences } from '@/src/lib/ui-prefs';
import { triggerAppleUiSound } from '@/src/lib/ui-sound';
import type { ThemeMode, ThemeTransitionOrigin } from '@/src/hooks/useTheme';
import {
  sanitizeCommunityHandle,
  type CommunityPreference,
} from '@/src/lib/community';
import { computeScrollEdgeState } from '@/src/lib/sheet-chrome';
import { cn } from '@/src/lib/utils';

export type SettingsTabId =
  | 'general'
  | 'appearance'
  | 'library'
  | 'player'
  | 'sync'
  | 'community'
  | 'shortcuts';

interface SystemSettingsDialogProps {
  updater: ReturnType<typeof useAppUpdater>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialTab?: SettingsTabId;
  activeProfile: UserProfile;
  theme: ThemeMode;
  onSetTheme: (mode: ThemeMode, origin?: ThemeTransitionOrigin) => void;
  reduceTransparency: boolean;
  onToggleReduceTransparency: () => void;
  uiPrefs: UiPreferences;
  onUpdateUiPrefs: (patch: Partial<UiPreferences>) => void;
  communityPref: CommunityPreference;
  onUpdateCommunityPref: (patch: Partial<CommunityPreference>) => void;
  onOpenCommunityHub?: () => void;
  onPreviewGiftReveal?: () => void;
  user: User | null;
  authLoading: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  pgSync?: PgSyncSnapshot;
  onSyncPgNow?: () => void;
  onOpenProfileSwitcher: () => void;
  onOpenProfilePreferences: () => void;
  onOpenImportExport: () => void;
  onOpenOnboarding: () => void;
  onOpenKeyboardShortcuts: () => void;
}

function MacSwitch({
  checked,
  onChange,
  ariaLabel,
  testId,
  uiSound,
}: {
  checked: boolean;
  onChange: () => void;
  ariaLabel: string;
  testId?: string;
  uiSound?: 'none' | 'click' | 'select' | 'toggleOn' | 'toggleOff' | 'confirm';
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      data-testid={testId}
      data-ui-sound={uiSound}
      onClick={onChange}
      className={cn(
        'relative inline-flex h-[24px] w-[42px] shrink-0 items-center rounded-full p-[2px] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)]',
        checked
          ? 'bg-[var(--accent)]'
          : 'bg-black/[0.14] dark:bg-white/[0.16]'
      )}
    >
      <motion.span
        layout
        transition={APPLE_SPRING_SNAPPY}
        className={cn(
          'block h-[20px] w-[20px] rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.22)]',
          checked ? 'ml-auto' : 'ml-0'
        )}
      />
    </button>
  );
}

function SettingsGroup({
  title,
  children,
}: {
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2">
      {title && (
        <h3 className="px-1.5 text-[12px] font-semibold text-[var(--text-secondary)]">
          {title}
        </h3>
      )}
      <div className="replay-settings-group divide-y divide-[var(--border-hairline)] rounded-[16px] overflow-hidden">
        {children}
      </div>
    </section>
  );
}

function SettingsRow({
  label,
  description,
  control,
}: {
  label: string;
  description?: string;
  control: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px] font-medium text-[var(--text-primary)] leading-snug">
          {label}
        </p>
        {description && (
          <p className="mt-0.5 text-[12px] text-[var(--text-secondary)] leading-relaxed">
            {description}
          </p>
        )}
      </div>
      <div className="shrink-0">{control}</div>
    </div>
  );
}

export function SystemSettingsDialog({
  updater,
  open,
  onOpenChange,
  initialTab = 'general',
  activeProfile,
  theme,
  onSetTheme,
  reduceTransparency,
  onToggleReduceTransparency,
  uiPrefs,
  onUpdateUiPrefs,
  communityPref,
  onUpdateCommunityPref,
  onOpenCommunityHub,
  onPreviewGiftReveal,
  user,
  authLoading,
  onSignIn,
  onSignOut,
  pgSync,
  onSyncPgNow,
  onOpenProfileSwitcher,
  onOpenProfilePreferences,
  onOpenImportExport,
  onOpenOnboarding,
  onOpenKeyboardShortcuts,
}: SystemSettingsDialogProps) {
  const { t, locale, setLocale, supportedLocales } = useI18n();
  const isPt = locale === 'pt-BR';
  const isJa = locale === 'ja';

  const [activeTab, setActiveTab] = useState<SettingsTabId>(initialTab);
  const [scrolledTop, setScrolledTop] = useState(false);
  const canvasRef = useRef<HTMLDivElement>(null);
  const [playerPrefs, setPlayerPrefs] = useState<PlayerPreferences>(() =>
    loadPlayerPreferences(undefined, activeProfile.id)
  );

  const handleCanvasScroll = useCallback(() => {
    const el = canvasRef.current;
    if (!el) return;
    const edge = computeScrollEdgeState(
      el.scrollTop,
      el.scrollHeight,
      el.clientHeight
    );
    setScrolledTop(edge.scrolledFromTop);
  }, []);

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
      setPlayerPrefs(loadPlayerPreferences(undefined, activeProfile.id));
      setScrolledTop(false);
    }
  }, [open, initialTab, activeProfile.id]);

  useEffect(() => {
    if (canvasRef.current) {
      canvasRef.current.scrollTop = 0;
    }
    setScrolledTop(false);
  }, [activeTab]);

  const updatePlayerPref = (patch: Partial<PlayerPreferences>) => {
    const next = savePlayerPreferences(patch, undefined, activeProfile.id);
    setPlayerPrefs(next);
  };

  const settingsShortcut = formatPlatformShortcut({ key: ',', mod: true });
  const spotlightShortcut = formatPlatformShortcut({ key: 'K', mod: true });
  const sidebarShortcut = formatPlatformShortcut({ key: '\\', mod: true });

  const copy = isPt
    ? {
        title: 'Ajustes',
        subtitle: 'Personalize aparência, biblioteca, player e sincronização do REPLAY.',
        close: 'Fechar ajustes',
        tabs: {
          general: 'Geral',
          appearance: 'Aparência',
          library: 'Biblioteca',
          player: 'Player e OSD',
          sync: 'Sincronização',
          community: 'Comunidade',
          shortcuts: 'Atalhos',
        },
        general: {
          languageGroup: 'Idioma e região',
          languageLabel: 'Idioma da interface',
          languageDesc: 'Aplicado imediatamente aos menus, coleções e player.',
          profileGroup: 'Perfil ativo',
          switchProfile: 'Trocar perfil',
          streamingPrefs: 'Streaming e Drive',
          guideLabel: 'Guia de boas-vindas',
          guideDesc: 'Reveja o tour inicial e a configuração do seu catálogo.',
          openGuide: 'Abrir guia',
        },
        appearance: {
          themeGroup: 'Tema visual',
          light: 'Claro',
          dark: 'Escuro',
          materialGroup: 'Acessibilidade e material',
          reduceTransparency: 'Reduzir transparência',
          reduceTransparencyDesc:
            'Substitui camadas translúcidas Liquid Glass por superfícies sólidas de maior contraste.',
          soundEffects: 'Efeitos sonoros táteis',
          soundEffectsDesc:
            'Toque físico discreto em botões, alternadores e capas. Ativo por padrão no celular e TV; opcional no PC.',
        },
        library: {
          layoutGroup: 'Grade e densidade',
          densityLabel: 'Densidade da grade',
          densityDesc: 'Controla quantas capas cabem por linha na biblioteca.',
          compact: 'Compacta',
          comfortable: 'Padrão',
          spacious: 'Espaçosa',
          ergonomicsGroup: 'Navegação e continuidade',
          continueLabel: 'Faixa "Continuar"',
          continueDesc:
            'Exibe jogos em andamento e animes ativos no topo de Todos para retomada rápida.',
          quickLookLabel: 'Visualização Rápida (Espaço)',
          quickLookDesc:
            'Pressione Espaço em um título focado para inspecionar e atualizar sem sair da grade.',
        },
        player: {
          playbackGroup: 'Reprodução padrão',
          speedLabel: 'Velocidade padrão',
          seekLabel: 'Salto nas setas (← / →)',
          autoplayLabel: 'Reproduzir próximo episódio automaticamente',
          autoplayDesc: 'Exibe a contagem regressiva e avança ao fim do episódio.',
          captionsGroup: 'Legendas estilo Apple TV',
          captionPresetsLabel: 'Predefinições de acessibilidade',
          captionCustomBadge: 'Personalizado',
          captionPreviewSample:
            '“A jornada importa tanto quanto o destino.”',
          captionSize: 'Tamanho',
          captionStyle: 'Fundo e contraste',
          captionFont: 'Tipografia',
          captionColor: 'Cor do texto',
          captionPosition: 'Posição na tela',
          positions: { low: 'Baixa', normal: 'Padrão', high: 'Alta' },
          autoTranslate: 'Tradução inteligente de legendas',
          autoTranslateDesc:
            'Traduz automaticamente faixas em outro idioma para o idioma do app.',
          audioAssistedTranslate: 'Ouvir áudio original na tradução IA',
          audioAssistedTranslateDesc:
            'Opcional (Drive): usa trechos curtos do áudio japonês e o elenco do anime para acertar concordância de gênero.',
          sizes: { small: 'Pequena', medium: 'Média', large: 'Grande', xlarge: 'Extra' },
          styles: {
            shadow: 'Sombra limpa',
            outline: 'Contorno nítido',
            glass: 'Vidro escuro',
            'high-contrast': 'Alto contraste',
          },
          fonts: {
            system: 'Sistema (SF)',
            rounded: 'Arredondada',
            serif: 'Serifada',
            cinema: 'Cinema',
            mono: 'Monoespaçada',
          },
          colors: { white: 'Branco', yellow: 'Amarelo', ice: 'Gelo' },
        },
        sync: {
          cloudGroup: 'Nuvem e conta',
          signedInAs: 'Conectado como',
          localOnly: 'Modo local (sem conta conectada)',
          signIn: 'Entrar com Google',
          signOut: 'Sair',
          pgGroup: 'Fila offline PostgreSQL',
          pgStatus: 'Estado da fila',
          pgPending: 'operações pendentes',
          pgSynced: 'Sincronizado',
          syncNow: 'Sincronizar agora',
          backupGroup: 'Backup e migração',
          backupLabel: 'Importar ou exportar biblioteca',
          backupDesc: 'Suporta JSON, CSV, Steam e MyAnimeList.',
          openBackup: 'Abrir…',
        },
        shortcuts: {
          groupTitle: 'Atalhos principais',
          openSettings: 'Abrir Ajustes',
          quickLook: 'Visualização Rápida do item focado',
          spotlight: 'Busca rápida Spotlight',
          toggleSidebar: 'Recolher ou expandir barra lateral',
          allShortcuts: 'Ver todos os atalhos de teclado',
          openFull: 'Abrir guia completo',
        },
      }
    : isJa
      ? {
          title: '設定',
          subtitle: 'REPLAY の外観、ライブラリ、プレーヤー、同期を管理します。',
          close: '設定を閉じる',
          tabs: {
            general: '一般',
            appearance: '外観',
            library: 'ライブラリ',
            player: 'プレーヤーとOSD',
            sync: '同期とデータ',
            community: 'コミュニティ',
            shortcuts: 'ショートカット',
          },
          general: {
            languageGroup: '言語と地域',
            languageLabel: '表示言語',
            languageDesc: 'メニュー、コレクション、プレーヤーに即時反映されます。',
            profileGroup: 'アクティブプロフィール',
            switchProfile: 'プロフィール切替',
            streamingPrefs: 'ストリーミング設定',
            guideLabel: '初期設定ガイド',
            guideDesc: '初期セットアップと使い方を見直します。',
            openGuide: 'ガイドを開く',
          },
          appearance: {
            themeGroup: '外観モード',
            light: 'ライト',
            dark: 'ダーク',
            materialGroup: 'アクセシビリティとマテリアル',
            reduceTransparency: '透明度を下げる',
            reduceTransparencyDesc:
              'Liquid Glass の半透明レイヤーを高コントラストな不透明サーフェスに切り替えます。',
            soundEffects: 'タッチ操作音',
            soundEffectsDesc:
              'ボタンやカード選択時の控えめなクリック音。スマホ・TVでは標準オン、PCではオフです。',
          },
          library: {
            layoutGroup: 'グリッドと密度',
            densityLabel: 'グリッド密度',
            densityDesc: '1行に表示するカバーの密度を調整します。',
            compact: 'コンパクト',
            comfortable: '標準',
            spacious: 'ゆったり',
            ergonomicsGroup: 'ナビゲーション',
            continueLabel: '「続ける」シェルフ',
            continueDesc: 'プレイ中・視聴中の作品をトップに表示します。',
            quickLookLabel: 'クイックルック（Space）',
            quickLookDesc: '選択中の作品を Space キーで素早くプレビューします。',
          },
          player: {
            playbackGroup: '再生の既定値',
            speedLabel: '既定の再生速度',
            seekLabel: 'シーク間隔（← / →）',
            autoplayLabel: '次のエピソードを自動再生',
            autoplayDesc: '終了時にカウントダウン後に次の話を再生します。',
            captionsGroup: 'Apple TV スタイル字幕',
            captionPresetsLabel: 'アクセシビリティプリセット',
            captionCustomBadge: 'カスタム',
            captionPreviewSample: '「旅そのものが目的地と同じくらい大切だ。」',
            captionSize: 'サイズ',
            captionStyle: '背景とコントラスト',
            captionFont: 'フォント',
            captionColor: '文字色',
            captionPosition: '表示位置',
            positions: { low: '低', normal: '標準', high: '高' },
            autoTranslate: 'スマート字幕翻訳',
            autoTranslateDesc: '異なる言語の字幕を自動で翻訳します。',
            audioAssistedTranslate: '原音声を参照してAI翻訳を補正',
            audioAssistedTranslateDesc:
              '任意（Drive再生時）：日本語音声とキャスト情報を使い、性別・口調の翻訳精度を高めます。',
            sizes: { small: '小', medium: '中', large: '大', xlarge: '特大' },
            styles: {
              shadow: 'シャドウ',
              outline: 'アウトライン',
              glass: 'ダークグラス',
              'high-contrast': '高コントラスト',
            },
            fonts: {
              system: 'システム',
              rounded: '丸ゴシック',
              serif: '明朝',
              cinema: 'シネマ',
              mono: '等幅',
            },
            colors: { white: 'ホワイト', yellow: 'イエロー', ice: 'アイス' },
          },
          sync: {
            cloudGroup: 'クラウドとアカウント',
            signedInAs: 'ログイン中',
            localOnly: 'ローカルモード（未ログイン）',
            signIn: 'Google でログイン',
            signOut: 'ログアウト',
            pgGroup: 'PostgreSQL オフラインキュー',
            pgStatus: '同期状態',
            pgPending: '件の保留中操作',
            pgSynced: '同期済み',
            syncNow: '今すぐ同期',
            backupGroup: 'バックアップと移行',
            backupLabel: 'インポート / エクスポート',
            backupDesc: 'JSON、CSV、Steam、MyAnimeList に対応。',
            openBackup: '開く…',
          },
          shortcuts: {
            groupTitle: '主なショートカット',
            openSettings: '設定を開く',
            quickLook: 'クイックルックを開く',
            spotlight: 'Spotlight 検索を開く',
            toggleSidebar: 'サイドバーを開閉',
            allShortcuts: 'すべてのショートカットを表示',
            openFull: '一覧を開く',
          },
        }
      : {
          title: 'Settings',
          subtitle: 'Customize REPLAY appearance, library density, cinema player, and sync.',
          close: 'Close settings',
          tabs: {
            general: 'General',
            appearance: 'Appearance',
            library: 'Library',
            player: 'Player & OSD',
            sync: 'Sync & Data',
            community: 'Community',
            shortcuts: 'Shortcuts',
          },
          general: {
            languageGroup: 'Language & Region',
            languageLabel: 'Interface language',
            languageDesc: 'Applies immediately across menus, collections, and player.',
            profileGroup: 'Active Profile',
            switchProfile: 'Switch Profile',
            streamingPrefs: 'Streaming & Drive',
            guideLabel: 'Welcome Guide',
            guideDesc: 'Revisit the setup walkthrough and catalog onboarding.',
            openGuide: 'Open Guide',
          },
          appearance: {
            themeGroup: 'Theme',
            light: 'Light',
            dark: 'Dark',
            materialGroup: 'Accessibility & Material',
            reduceTransparency: 'Reduce Transparency',
            reduceTransparencyDesc:
              'Replaces translucent Liquid Glass layers with higher-contrast opaque surfaces.',
            soundEffects: 'Tactile Sound Effects',
            soundEffectsDesc:
              'Subtle physical clicks on buttons, switches, and cards. On by default on mobile & TV; optional on desktop.',
          },
          library: {
            layoutGroup: 'Grid & Density',
            densityLabel: 'Cover grid density',
            densityDesc: 'Controls how many covers appear per row across your library.',
            compact: 'Compact',
            comfortable: 'Standard',
            spacious: 'Spacious',
            ergonomicsGroup: 'Navigation & Continuity',
            continueLabel: '"Continue" Up Next shelf',
            continueDesc:
              'Shows currently playing titles at the top of All for one-click resumption.',
            quickLookLabel: 'Quick Look (Spacebar)',
            quickLookDesc:
              'Press Space on a focused title to preview and update without leaving the grid.',
          },
          player: {
            playbackGroup: 'Default Playback',
            speedLabel: 'Default speed',
            seekLabel: 'Arrow seek step (← / →)',
            autoplayLabel: 'Auto-play next episode',
            autoplayDesc: 'Shows Up Next countdown and advances automatically.',
            captionsGroup: 'Apple TV Caption Style',
            captionPresetsLabel: 'Accessibility presets',
            captionCustomBadge: 'Custom',
            captionPreviewSample:
              '“The journey matters just as much as the destination.”',
            captionSize: 'Size',
            captionStyle: 'Background & contrast',
            captionFont: 'Font',
            captionColor: 'Text color',
            captionPosition: 'Screen position',
            positions: { low: 'Low', normal: 'Normal', high: 'High' },
            autoTranslate: 'Smart subtitle translation',
            autoTranslateDesc:
              'Automatically translates foreign subtitle tracks to your app language.',
            audioAssistedTranslate: 'Listen to original audio (AI + Gender)',
            audioAssistedTranslateDesc:
              'Optional (Drive streams): sends short Japanese audio clips with the anime cast to improve grammatical gender agreement.',
            sizes: { small: 'Small', medium: 'Medium', large: 'Large', xlarge: 'Extra' },
            styles: {
              shadow: 'Clean shadow',
              outline: 'Crisp outline',
              glass: 'Dark glass',
              'high-contrast': 'High contrast',
            },
            fonts: {
              system: 'System (SF)',
              rounded: 'Rounded',
              serif: 'Serif',
              cinema: 'Cinema',
              mono: 'Monospace',
            },
            colors: { white: 'White', yellow: 'Yellow', ice: 'Ice' },
          },
          sync: {
            cloudGroup: 'Cloud & Account',
            signedInAs: 'Signed in as',
            localOnly: 'Local mode (not signed in)',
            signIn: 'Sign in with Google',
            signOut: 'Sign out',
            pgGroup: 'PostgreSQL Offline Queue',
            pgStatus: 'Queue status',
            pgPending: 'pending operations',
            pgSynced: 'Synced',
            syncNow: 'Sync now',
            backupGroup: 'Backup & Migration',
            backupLabel: 'Import or export library',
            backupDesc: 'Supports JSON, CSV, Steam, and MyAnimeList.',
            openBackup: 'Open…',
          },
          shortcuts: {
            groupTitle: 'Core Shortcuts',
            openSettings: 'Open Settings',
            quickLook: 'Quick Look focused title',
            spotlight: 'Spotlight Quick Search',
            toggleSidebar: 'Toggle sidebar',
            allShortcuts: 'Browse all keyboard shortcuts',
            openFull: 'Open full guide',
          },
        };

  const tabItems: Array<{
    id: SettingsTabId;
    label: string;
    icon: typeof Settings;
  }> = [
    { id: 'general', label: copy.tabs.general, icon: Settings },
    { id: 'appearance', label: copy.tabs.appearance, icon: Palette },
    { id: 'library', label: copy.tabs.library, icon: LayoutGrid },
    { id: 'player', label: copy.tabs.player, icon: Film },
    { id: 'sync', label: copy.tabs.sync, icon: Cloud },
    { id: 'community', label: copy.tabs.community, icon: Users },
    { id: 'shortcuts', label: copy.tabs.shortcuts, icon: Keyboard },
  ];

  const panelId = useId();
  const handleCategoryKey = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const vertical = event.currentTarget.getAttribute('aria-orientation') === 'vertical';
    let key = event.key;
    if (vertical) {
      if (key === 'ArrowLeft' || key === 'ArrowRight') return;
      if (key === 'ArrowDown') key = 'ArrowRight';
      if (key === 'ArrowUp') key = 'ArrowLeft';
    }
    const current = tabItems.findIndex((item) => item.id === activeTab);
    const next = resolveRovingTabIndex(current, tabItems.length, key);
    if (next === null) return;
    event.preventDefault();
    setActiveTab(tabItems[next].id);
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next].focus();
  };

  const captionSizeClass: Record<SubtitleFontSize, string> = {
    small: 'text-[13px]',
    medium: 'text-[15.5px]',
    large: 'text-[18px]',
    xlarge: 'text-[21px]',
  };

  const captionStyleClass: Record<SubtitleVisualStyle, string> = {
    shadow: 'bg-transparent [text-shadow:0_2px_8px_rgba(0,0,0,0.92),0_1px_2px_rgba(0,0,0,0.95)]',
    outline:
      'bg-transparent [text-shadow:-1px_-1px_0_#000,1px_-1px_0_#000,-1px_1px_0_#000,1px_1px_0_#000,0_2px_6px_rgba(0,0,0,0.9)]',
    glass:
      'rounded-[10px] bg-black/62 backdrop-blur-md px-3.5 py-1.5 border border-white/12',
    'high-contrast': 'rounded-[8px] bg-black/92 px-3.5 py-1.5',
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        flush
        hideCloseButton
        data-testid="system-settings-dialog"
        className="sm:max-w-[820px] sm:h-[640px] sm:max-h-[86dvh]"
      >
        {/* Top macOS System Settings Window Bar */}
        <div
          data-scrolled={scrolledTop ? 'true' : 'false'}
          className="replay-sheet-chrome-top flex items-center justify-between gap-3 px-5 py-3.5 shrink-0"
        >
          <DialogHeader className="space-y-0.5 pr-0 text-left">
            <DialogTitle className="flex items-center gap-2 text-[15.5px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
              <Settings className="h-4 w-4 text-[var(--accent)]" strokeWidth={2} />
              <span>{copy.title}</span>
            </DialogTitle>
            <DialogDescription className="text-[12px] text-[var(--text-secondary)]">
              {copy.subtitle}
              <span className="block">REPLAY {import.meta.env.VITE_REPLAY_VERSION} · {import.meta.env.VITE_REPLAY_REVISION}</span>
            </DialogDescription>
          </DialogHeader>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label={copy.close}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <X className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>

        {/* Mobile Category Strip (< md) */}
        <div
          role="tablist"
          onKeyDown={handleCategoryKey}
          aria-label={copy.title}
          className="flex md:hidden items-center gap-1.5 overflow-x-auto border-b border-[var(--border-hairline)] px-4 py-2.5 shrink-0"
        >
          {tabItems.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls={panelId}
                tabIndex={active ? 0 : -1}
                data-testid={`settings-mobile-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  'inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium transition-colors whitespace-nowrap cursor-pointer focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2',
                  active
                    ? 'bg-[var(--accent-solid)] text-[var(--accent-foreground)]'
                    : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                )}
              >
                <Icon className="h-3.5 w-3.5" strokeWidth={2} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* 2-Column macOS System Settings Split View */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Desktop Left Settings Source List */}
          <div
            role="tablist"
            aria-orientation="vertical"
            onKeyDown={handleCategoryKey}
            aria-label={copy.title}
            className="hidden md:flex w-[220px] shrink-0 flex-col border-r border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/85 p-2.5 gap-0.5 overflow-y-auto"
          >
            {tabItems.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`settings-tab-${tab.id}`}
                  role="tab"
                  aria-controls={panelId}
                  aria-selected={active}
                  tabIndex={active ? 0 : -1}
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    'flex h-[36px] w-full items-center gap-2.5 rounded-[10px] px-2.5 text-[13px] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2',
                    active
                      ? 'bg-[var(--accent-solid)] text-[var(--accent-foreground)] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.12)]'
                      : 'text-[var(--text-primary)]/90 hover:bg-[var(--bg-hover)] font-normal'
                  )}
                >
                  <span
                    className={cn(
                      'inline-flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-[6px] transition-colors',
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-[var(--bg-subtle)] text-[var(--accent)]'
                    )}
                  >
                    <Icon className="h-[13.5px] w-[13.5px]" strokeWidth={2} />
                  </span>
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Right Settings Detail Canvas */}
          <div
            ref={canvasRef}
            id={panelId}
            role="tabpanel"
            aria-label={copy.tabs[activeTab]}
            tabIndex={0}
            onScroll={handleCanvasScroll}
            data-testid="settings-detail-canvas"
            className="replay-settings-canvas focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)] min-w-0 flex-1 overflow-y-auto p-5 sm:p-6 space-y-5"
          >
            {activeTab === 'general' && (
              <>
                <SettingsGroup title={copy.general.languageGroup}>
                  <SettingsRow
                    label={copy.general.languageLabel}
                    description={copy.general.languageDesc}
                    control={
                      <div
                        role="radiogroup"
                        aria-label={copy.general.languageLabel}
                        className="inline-flex rounded-[9px] bg-[var(--bg-subtle)] p-[2.5px]"
                      >
                        {supportedLocales.map((item) => {
                          const selected = locale === item.code;
                          return (
                            <button
                              key={item.code}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              onClick={() => setLocale(item.code as AppLocale)}
                              className={cn(
                                'relative h-[28px] rounded-[7px] px-2.5 text-[12px] font-medium transition-colors cursor-pointer',
                                selected
                                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_1px_2.5px_rgba(0,0,0,0.12)]'
                                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                              )}
                            >
                              {item.shortCode}
                            </button>
                          );
                        })}
                      </div>
                    }
                  />
                </SettingsGroup>

                {updater.isDesktopTauri && (
                  <SettingsGroup title={t.updater.settings}>
                    <UpdateSettings updater={updater} />
                  </SettingsGroup>
                )}
                <SettingsGroup title={copy.general.profileGroup}>
                  <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
                    <div className="flex items-center gap-3 min-w-0">
                      <ProfileAvatarBadge profile={activeProfile} size="sm" />
                      <div className="min-w-0">
                        <p className="truncate text-[13.5px] font-semibold text-[var(--text-primary)]">
                          {activeProfile.name}
                        </p>
                        <p className="truncate text-[12px] text-[var(--text-secondary)]">
                          {!authLoading && user?.email
                            ? user.email
                            : copy.sync.localOnly}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          onOpenChange(false);
                          onOpenProfilePreferences();
                        }}
                        className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                        <span>{copy.general.streamingPrefs}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onOpenChange(false);
                          onOpenProfileSwitcher();
                        }}
                        className="replay-primary-pill inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[12px] font-medium cursor-pointer"
                      >
                        <Users className="h-3.5 w-3.5" />
                        <span>{copy.general.switchProfile}</span>
                      </button>
                    </div>
                  </div>
                  <SettingsRow
                    label={copy.general.guideLabel}
                    description={copy.general.guideDesc}
                    control={
                      <button
                        type="button"
                        onClick={() => {
                          onOpenChange(false);
                          onOpenOnboarding();
                        }}
                        className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                      >
                        <Compass className="h-3.5 w-3.5 text-[var(--accent)]" />
                        <span>{copy.general.openGuide}</span>
                      </button>
                    }
                  />
                </SettingsGroup>
              </>
            )}

            {activeTab === 'appearance' && (
              <>
                <SettingsGroup title={copy.appearance.themeGroup}>
                  <div className="grid grid-cols-2 gap-3 p-4">
                    {(
                      [
                        {
                          mode: 'light' as const,
                          label: copy.appearance.light,
                          icon: Sun,
                          previewBg: 'bg-[#f5f5f7]',
                          previewSidebar: 'bg-[#e8e8ed]',
                          previewCard: 'bg-white border-black/10',
                        },
                        {
                          mode: 'dark' as const,
                          label: copy.appearance.dark,
                          icon: Moon,
                          previewBg: 'bg-[#161618]',
                          previewSidebar: 'bg-[#222225]',
                          previewCard: 'bg-[#2c2c30] border-white/10',
                        },
                      ] as const
                    ).map((option) => {
                      const active = theme === option.mode;
                      const Icon = option.icon;
                      return (
                        <button
                          key={option.mode}
                          type="button"
                          data-testid={`settings-theme-${option.mode}`}
                          aria-pressed={active}
                          onClick={(e) =>
                            onSetTheme(option.mode, {
                              currentTarget: e.currentTarget,
                            })
                          }
                          className={cn(
                            'group flex flex-col items-start gap-2.5 rounded-[12px] border p-3 text-left transition-[background-color,border-color,box-shadow] duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                            active
                              ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/25 bg-[var(--bg-active)]/40'
                              : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
                          )}
                        >
                          {/* Crisp miniature macOS window thumbnail */}
                          <div
                            aria-hidden="true"
                            className={cn(
                              'flex h-[68px] w-full overflow-hidden rounded-[8px] border border-black/10 dark:border-white/10',
                              option.previewBg
                            )}
                          >
                            <div
                              className={cn(
                                'w-[30%] h-full p-2 space-y-1.5',
                                option.previewSidebar
                              )}
                            >
                              <div className="h-1.5 w-7 rounded-full bg-[#007AFF]/70" />
                              <div className="h-1.5 w-9 rounded-full bg-current opacity-15" />
                              <div className="h-1.5 w-6 rounded-full bg-current opacity-15" />
                            </div>
                            <div className="flex-1 p-2 grid grid-cols-3 gap-1.5 content-start">
                              {[0, 1, 2].map((idx) => (
                                <div
                                  key={idx}
                                  className={cn(
                                    'h-8 rounded-[4px] border',
                                    option.previewCard
                                  )}
                                />
                              ))}
                            </div>
                          </div>
                          <div className="flex w-full items-center justify-between">
                            <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-primary)]">
                              <Icon className="h-3.5 w-3.5 text-[var(--accent)]" />
                              {option.label}
                            </span>
                            {active && (
                              <span className="inline-flex h-4.5 w-4.5 items-center justify-center rounded-full bg-[var(--accent)] text-white">
                                <Check className="h-3 w-3" strokeWidth={2.6} />
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </SettingsGroup>

                <SettingsGroup title={copy.appearance.materialGroup}>
                  <SettingsRow
                    label={copy.appearance.reduceTransparency}
                    description={copy.appearance.reduceTransparencyDesc}
                    control={
                      <MacSwitch
                        checked={reduceTransparency}
                        onChange={onToggleReduceTransparency}
                        ariaLabel={copy.appearance.reduceTransparency}
                        testId="settings-reduce-transparency-switch"
                      />
                    }
                  />
                  <SettingsRow
                    label={copy.appearance.soundEffects}
                    description={copy.appearance.soundEffectsDesc}
                    control={
                      <MacSwitch
                        checked={uiPrefs.soundEffectsEnabled}
                        uiSound="none"
                        onChange={() => {
                          const nextEnabled = !uiPrefs.soundEffectsEnabled;
                          onUpdateUiPrefs({
                            soundEffectsEnabled: nextEnabled,
                          });
                          triggerAppleUiSound(
                            nextEnabled ? 'toggleOn' : 'toggleOff',
                            true
                          );
                        }}
                        ariaLabel={copy.appearance.soundEffects}
                        testId="settings-sound-effects-switch"
                      />
                    }
                  />
                </SettingsGroup>
              </>
            )}

            {activeTab === 'library' && (
              <>
                <SettingsGroup title={copy.library.layoutGroup}>
                  <SettingsRow
                    label={copy.library.densityLabel}
                    description={copy.library.densityDesc}
                    control={
                      <div
                        role="radiogroup"
                        aria-label={copy.library.densityLabel}
                        className="inline-flex rounded-[9px] bg-[var(--bg-subtle)] p-[2.5px]"
                      >
                        {(
                          [
                            { id: 'compact' as GridDensity, label: copy.library.compact },
                            { id: 'comfortable' as GridDensity, label: copy.library.comfortable },
                            { id: 'spacious' as GridDensity, label: copy.library.spacious },
                          ] as const
                        ).map((opt) => {
                          const selected = uiPrefs.gridDensity === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              data-testid={`settings-density-${opt.id}`}
                              onClick={() =>
                                onUpdateUiPrefs({ gridDensity: opt.id })
                              }
                              className={cn(
                                'relative h-[28px] rounded-[7px] px-2.5 text-[12px] font-medium transition-colors whitespace-nowrap cursor-pointer',
                                selected
                                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_1px_2.5px_rgba(0,0,0,0.12)]'
                                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                              )}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    }
                  />
                </SettingsGroup>

                <SettingsGroup title={copy.library.ergonomicsGroup}>
                  <SettingsRow
                    label={copy.library.continueLabel}
                    description={copy.library.continueDesc}
                    control={
                      <MacSwitch
                        checked={uiPrefs.showContinueShelf}
                        onChange={() =>
                          onUpdateUiPrefs({
                            showContinueShelf: !uiPrefs.showContinueShelf,
                          })
                        }
                        ariaLabel={copy.library.continueLabel}
                        testId="settings-continue-shelf-switch"
                      />
                    }
                  />
                  <SettingsRow
                    label={copy.library.quickLookLabel}
                    description={copy.library.quickLookDesc}
                    control={
                      <MacSwitch
                        checked={uiPrefs.enableQuickLook}
                        onChange={() =>
                          onUpdateUiPrefs({
                            enableQuickLook: !uiPrefs.enableQuickLook,
                          })
                        }
                        ariaLabel={copy.library.quickLookLabel}
                        testId="settings-quick-look-switch"
                      />
                    }
                  />
                </SettingsGroup>
              </>
            )}

            {activeTab === 'player' && (
              <>
                <SettingsGroup title={copy.player.playbackGroup}>
                  <SettingsRow
                    label={copy.player.speedLabel}
                    control={
                      <select
                        aria-label={copy.player.speedLabel}
                        value={playerPrefs.playbackRate}
                        onChange={(e) =>
                          updatePlayerPref({
                            playbackRate: Number(e.target.value) as PlaybackSpeed,
                          })
                        }
                        className="h-8 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-2.5 text-[12.5px] font-medium text-[var(--text-primary)] tabular-nums focus:border-[var(--accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/45 cursor-pointer"
                      >
                        {PLAYBACK_SPEEDS.map((speed) => (
                          <option key={speed} value={speed}>
                            {speed}×
                          </option>
                        ))}
                      </select>
                    }
                  />
                  <SettingsRow
                    label={copy.player.seekLabel}
                    control={
                      <div className="inline-flex rounded-[9px] bg-[var(--bg-subtle)] p-[2.5px]">
                        {SEEK_INTERVAL_OPTIONS.map((sec) => {
                          const active = playerPrefs.seekIntervalSeconds === sec;
                          return (
                            <button
                              key={sec}
                              type="button"
                              onClick={() =>
                                updatePlayerPref({ seekIntervalSeconds: sec })
                              }
                              className={cn(
                                'h-[26px] rounded-[7px] px-2.5 text-[12px] font-medium tabular-nums transition-colors cursor-pointer',
                                active
                                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.12)]'
                                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                              )}
                            >
                              {sec}s
                            </button>
                          );
                        })}
                      </div>
                    }
                  />
                  <SettingsRow
                    label={copy.player.autoplayLabel}
                    description={copy.player.autoplayDesc}
                    control={
                      <MacSwitch
                        checked={playerPrefs.autoplayNext}
                        onChange={() =>
                          updatePlayerPref({
                            autoplayNext: !playerPrefs.autoplayNext,
                          })
                        }
                        ariaLabel={copy.player.autoplayLabel}
                      />
                    }
                  />
                </SettingsGroup>

                <SettingsGroup title={copy.player.captionsGroup}>
                  {/* Live Apple TV-style Caption Preview Stage */}
                  <div
                    data-testid="settings-caption-preview"
                    className={cn(
                      'relative flex h-[116px] w-full justify-center overflow-hidden bg-[#141417] px-5 transition-[background-color,padding] duration-150',
                      playerPrefs.subtitleBottomPosition === 'high'
                        ? 'items-center pb-5'
                        : playerPrefs.subtitleBottomPosition === 'low'
                          ? 'items-end pb-2.5'
                          : 'items-end pb-4'
                    )}
                  >
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_25%_20%,rgba(255,255,255,0.12),transparent_55%),linear-gradient(to_top,rgba(0,0,0,0.68),transparent_65%)]"
                    />
                    <span
                      style={{
                        fontFamily:
                          SUBTITLE_FONT_CSS_MAP[playerPrefs.subtitleFontFamily],
                        color: SUBTITLE_COLOR_HEX_MAP[playerPrefs.subtitleColor],
                      }}
                      className={cn(
                        'relative z-10 max-w-full text-center font-medium leading-snug transition-[color,background-color,opacity,font-size] duration-150',
                        captionSizeClass[playerPrefs.subtitleSize],
                        captionStyleClass[playerPrefs.subtitleStyle]
                      )}
                    >
                      {copy.player.captionPreviewSample}
                    </span>
                  </div>

                  {/* One-click Apple TV Accessibility Caption Presets */}
                  {(() => {
                    const activePresetId = detectActiveCaptionPreset(playerPrefs);
                    return (
                      <div className="px-4 py-3.5 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[12.5px] font-medium text-[var(--text-primary)]">
                            {copy.player.captionPresetsLabel}
                          </span>
                          {activePresetId === null && (
                            <span
                              data-testid="settings-caption-custom-badge"
                              className="text-[11px] font-medium text-[var(--text-secondary)]"
                            >
                              {copy.player.captionCustomBadge}
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                          {APPLE_CAPTION_PRESETS.map((preset) => {
                            const selected = activePresetId === preset.id;
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                aria-pressed={selected}
                                data-testid={`settings-caption-preset-${preset.id}`}
                                onClick={() => updatePlayerPref(preset.patch)}
                                className={cn(
                                  'group flex flex-col items-start gap-1.5 rounded-[10px] border p-2 text-left transition-[background-color,border-color,box-shadow] duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                                  selected
                                    ? 'border-[var(--accent)] bg-[var(--bg-active)]/50 ring-1 ring-[var(--accent)]/30'
                                    : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]'
                                )}
                              >
                                <div
                                  aria-hidden="true"
                                  className="flex h-9 w-full items-center justify-center rounded-[6px] bg-[#161619] px-1.5"
                                >
                                  <span
                                    style={{
                                      fontFamily:
                                        SUBTITLE_FONT_CSS_MAP[
                                          preset.patch.subtitleFontFamily
                                        ],
                                      color:
                                        SUBTITLE_COLOR_HEX_MAP[
                                          preset.patch.subtitleColor
                                        ],
                                    }}
                                    className={cn(
                                      'text-[12.5px] font-semibold leading-none',
                                      preset.patch.subtitleStyle === 'glass' &&
                                        'rounded-md bg-black/55 px-1.5 py-0.5 border border-white/15',
                                      preset.patch.subtitleStyle === 'high-contrast' &&
                                        'rounded bg-black px-1.5 py-0.5',
                                      preset.patch.subtitleStyle === 'outline' &&
                                        '[text-shadow:-1px_-1px_0_#000,1px_-1px_0_#000,-1px_1px_0_#000,1px_1px_0_#000]'
                                    )}
                                  >
                                    Aa
                                  </span>
                                </div>
                                <span className="truncate w-full text-[11.5px] font-medium text-[var(--text-primary)]">
                                  {preset.labels[locale]}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}

                  <SettingsRow
                    label={copy.player.captionSize}
                    control={
                      <div className="inline-flex rounded-[9px] bg-[var(--bg-subtle)] p-[2.5px]">
                        {SUBTITLE_SIZE_OPTIONS.map((size) => {
                          const active = playerPrefs.subtitleSize === size;
                          return (
                            <button
                              key={size}
                              type="button"
                              onClick={() =>
                                updatePlayerPref({ subtitleSize: size })
                              }
                              className={cn(
                                'h-[26px] rounded-[7px] px-2 text-[11.5px] font-medium transition-colors cursor-pointer',
                                active
                                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.12)]'
                                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                              )}
                            >
                              {copy.player.sizes[size]}
                            </button>
                          );
                        })}
                      </div>
                    }
                  />

                  <SettingsRow
                    label={copy.player.captionStyle}
                    control={
                      <select
                        aria-label={copy.player.captionStyle}
                        value={playerPrefs.subtitleStyle}
                        onChange={(e) =>
                          updatePlayerPref({
                            subtitleStyle: e.target.value as SubtitleVisualStyle,
                          })
                        }
                        className="h-8 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-2.5 text-[12.5px] font-medium text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/45 cursor-pointer"
                      >
                        {SUBTITLE_STYLE_OPTIONS.map((style) => (
                          <option key={style} value={style}>
                            {copy.player.styles[style]}
                          </option>
                        ))}
                      </select>
                    }
                  />

                  <SettingsRow
                    label={copy.player.captionFont}
                    control={
                      <select
                        aria-label={copy.player.captionFont}
                        value={playerPrefs.subtitleFontFamily}
                        onChange={(e) =>
                          updatePlayerPref({
                            subtitleFontFamily: e.target
                              .value as SubtitleFontFamily,
                          })
                        }
                        className="h-8 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-2.5 text-[12.5px] font-medium text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/45 cursor-pointer"
                      >
                        {SUBTITLE_FONT_OPTIONS.map((font) => (
                          <option key={font} value={font}>
                            {copy.player.fonts[font]}
                          </option>
                        ))}
                      </select>
                    }
                  />

                  <SettingsRow
                    label={copy.player.captionColor}
                    control={
                      <div className="inline-flex rounded-[9px] bg-[var(--bg-subtle)] p-[2.5px]">
                        {SUBTITLE_COLOR_OPTIONS.map((color) => {
                          const active = playerPrefs.subtitleColor === color;
                          return (
                            <button
                              key={color}
                              type="button"
                              onClick={() =>
                                updatePlayerPref({
                                  subtitleColor: color as SubtitleTextColor,
                                })
                              }
                              className={cn(
                                'h-[26px] rounded-[7px] px-2.5 text-[11.5px] font-medium transition-colors cursor-pointer',
                                active
                                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.12)]'
                                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                              )}
                            >
                              {copy.player.colors[color]}
                            </button>
                          );
                        })}
                      </div>
                    }
                  />

                  <SettingsRow
                    label={copy.player.captionPosition}
                    control={
                      <div className="inline-flex rounded-[9px] bg-[var(--bg-subtle)] p-[2.5px]">
                        {SUBTITLE_POSITION_OPTIONS.map((pos) => {
                          const active = playerPrefs.subtitleBottomPosition === pos;
                          return (
                            <button
                              key={pos}
                              type="button"
                              onClick={() =>
                                updatePlayerPref({
                                  subtitleBottomPosition:
                                    pos as SubtitleBottomPosition,
                                })
                              }
                              className={cn(
                                'h-[26px] rounded-[7px] px-2.5 text-[11.5px] font-medium transition-colors cursor-pointer',
                                active
                                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.12)]'
                                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                              )}
                            >
                              {copy.player.positions[pos]}
                            </button>
                          );
                        })}
                      </div>
                    }
                  />

                  <SettingsRow
                    label={copy.player.autoTranslate}
                    description={copy.player.autoTranslateDesc}
                    control={
                      <MacSwitch
                        checked={playerPrefs.autoTranslateSubtitles}
                        onChange={() =>
                          updatePlayerPref({
                            autoTranslateSubtitles:
                              !playerPrefs.autoTranslateSubtitles,
                          })
                        }
                        ariaLabel={copy.player.autoTranslate}
                      />
                    }
                  />

                  <SettingsRow
                    label={copy.player.audioAssistedTranslate}
                    description={copy.player.audioAssistedTranslateDesc}
                    control={
                      <MacSwitch
                        checked={playerPrefs.audioAssistedSubtitleTranslation}
                        onChange={() =>
                          updatePlayerPref({
                            audioAssistedSubtitleTranslation:
                              !playerPrefs.audioAssistedSubtitleTranslation,
                          })
                        }
                        ariaLabel={copy.player.audioAssistedTranslate}
                        testId="settings-audio-assisted-translate-switch"
                      />
                    }
                  />
                </SettingsGroup>
              </>
            )}

            {activeTab === 'sync' && (
              <>
                <SettingsGroup title={copy.sync.cloudGroup}>
                  <SettingsRow
                    label={
                      !authLoading && user
                        ? `${copy.sync.signedInAs} ${user.displayName || user.email}`
                        : copy.sync.localOnly
                    }
                    description={user?.email ?? undefined}
                    control={
                      !authLoading && user ? (
                        <button
                          type="button"
                          onClick={onSignOut}
                          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                        >
                          <LogOut className="h-3.5 w-3.5" />
                          <span>{copy.sync.signOut}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={onSignIn}
                          className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 text-[12px] font-medium text-white hover:opacity-92 transition-opacity cursor-pointer"
                        >
                          <LogIn className="h-3.5 w-3.5" />
                          <span>{copy.sync.signIn}</span>
                        </button>
                      )
                    }
                  />
                </SettingsGroup>

                {pgSync && (
                  <SettingsGroup title={copy.sync.pgGroup}>
                    <SettingsRow
                      label={copy.sync.pgStatus}
                      description={
                        pgSync.pendingCount > 0
                          ? `${pgSync.pendingCount} ${copy.sync.pgPending}`
                          : copy.sync.pgSynced
                      }
                      control={
                        onSyncPgNow ? (
                          <button
                            type="button"
                            onClick={onSyncPgNow}
                            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                          >
                            <RefreshCw className="h-3.5 w-3.5 text-[var(--accent)]" />
                            <span>{copy.sync.syncNow}</span>
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)]">
                            <Database className="h-3.5 w-3.5" />
                            {pgSync.phase}
                          </span>
                        )
                      }
                    />
                  </SettingsGroup>
                )}

                <SettingsGroup title={copy.sync.backupGroup}>
                  <SettingsRow
                    label={copy.sync.backupLabel}
                    description={copy.sync.backupDesc}
                    control={
                      <button
                        type="button"
                        onClick={() => {
                          onOpenChange(false);
                          onOpenImportExport();
                        }}
                        className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                      >
                        <ArrowLeftRight className="h-3.5 w-3.5 text-[var(--accent)]" />
                        <span>{copy.sync.openBackup}</span>
                      </button>
                    }
                  />
                </SettingsGroup>
              </>
            )}

            {activeTab === 'community' && (
              <>
                <SettingsGroup
                  title={
                    isPt
                      ? 'Privacidade e Comunidade REPLAY'
                      : isJa
                        ? 'プライバシーとコミュニティ'
                        : 'Privacy & REPLAY Community'
                  }
                >
                  <SettingsRow
                    label={
                      isPt
                        ? 'Ativar modo Comunidade (Opcional)'
                        : isJa
                          ? 'REPLAY コミュニティを有効にする（任意）'
                          : 'Enable REPLAY Community (Optional)'
                    }
                    description={
                      isPt
                        ? 'Desativado por padrão. Quando desativado, o REPLAY opera 100% local-first, sem perfis públicos, comentários ou presentes.'
                        : isJa
                          ? '既定でオフです。オフの間は完全ローカルファーストで動作し、公開プロフィールやソーシャルUIは表示されません。'
                          : 'Off by default. While off, REPLAY stays 100% local-first with no public profiles, reviews, or social UI.'
                    }
                    control={
                      <MacSwitch
                        checked={communityPref.enabled}
                        onChange={() =>
                          onUpdateCommunityPref({
                            enabled: !communityPref.enabled,
                            handle:
                              communityPref.handle ||
                              sanitizeCommunityHandle(activeProfile.name),
                          })
                        }
                        ariaLabel={
                          isPt
                            ? 'Ativar modo Comunidade'
                            : isJa
                              ? 'コミュニティを有効にする'
                              : 'Enable Community mode'
                        }
                        testId="settings-community-enabled-switch"
                      />
                    }
                  />
                  {!communityPref.enabled && (
                    <div className="flex items-start gap-2.5 px-4 py-3 text-[12px] text-[var(--text-secondary)]">
                      <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)]" />
                      <span>
                        {isPt
                          ? 'Modo Local-First ativo: nenhuma consulta ou perfil público da Comunidade é carregado.'
                          : isJa
                            ? 'ローカルファースト稼働中：コミュニティの通信や公開プロフィールは一切実行されません。'
                            : 'Local-First Private mode is active: zero community queries or public profiles are loaded.'}
                      </span>
                    </div>
                  )}
                </SettingsGroup>

                {communityPref.enabled && (
                  <>
                    <SettingsGroup
                      title={
                        isPt
                          ? 'Seu perfil público (estilo MAL)'
                          : isJa
                            ? '公開プロフィール'
                            : 'Your public profile'
                      }
                    >
                      <SettingsRow
                        label={
                          isPt
                            ? 'Identificador (@handle)'
                            : isJa
                              ? '公開ハンドル (@handle)'
                              : 'Public handle (@handle)'
                        }
                        description={
                          isPt
                            ? 'Usado por amigos para encontrar seu perfil e enviar presentes de animes do Drive.'
                            : isJa
                              ? 'フレンドがあなたのプロフィールやギフト送信先を見つけるために使用されます。'
                              : 'Used by others to find your profile and send you Drive anime gifts.'
                        }
                        control={
                          <div className="flex items-center rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-2.5 h-8 focus-within:border-[var(--accent)]">
                            <span className="text-[12.5px] text-[var(--text-tertiary)] mr-0.5">
                              @
                            </span>
                            <input
                              type="text"
                              value={communityPref.handle}
                              maxLength={32}
                              data-testid="settings-community-handle-input"
                              onChange={(e) =>
                                onUpdateCommunityPref({
                                  handle: e.target.value,
                                })
                              }
                              placeholder={sanitizeCommunityHandle(activeProfile.name)}
                              className="w-[140px] bg-transparent text-[12.5px] font-medium text-[var(--text-primary)] focus:outline-none"
                            />
                          </div>
                        }
                      />
                      <div className="px-4 py-3 space-y-1.5">
                        <label
                          htmlFor="settings-community-bio"
                          className="block text-[13px] font-medium text-[var(--text-primary)]"
                        >
                          {isPt ? 'Biografia curta' : isJa ? '自己紹介' : 'Short bio'}
                        </label>
                        <textarea
                          id="settings-community-bio"
                          rows={2}
                          maxLength={240}
                          value={communityPref.bio}
                          onChange={(e) =>
                            onUpdateCommunityPref({ bio: e.target.value })
                          }
                          placeholder={
                            isPt
                              ? 'Conte seus gêneros favoritos, estúdios ou o que está assistindo...'
                              : isJa
                                ? '好きな作品やジャンルを一言で...'
                                : 'Share favorite studios, genres, or what you are watching...'
                          }
                          className="w-full resize-none rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3 py-2 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent)] focus:outline-none"
                        />
                      </div>
                    </SettingsGroup>

                    <SettingsGroup
                      title={
                        isPt
                          ? 'Atalhos da Comunidade e Presentes'
                          : isJa
                            ? 'コミュニティとギフト'
                            : 'Community & Gifting'
                      }
                    >
                      {onOpenCommunityHub && (
                        <SettingsRow
                          label={
                            isPt
                              ? 'Explorar perfis, reviews e presentes'
                              : isJa
                                ? 'プロフィール・レビュー・ギフトを開く'
                                : 'Browse profiles, reviews & gifts'
                          }
                          description={
                            isPt
                              ? 'Veja outros membros, leia reviews de animes e gerencie bibliotecas presenteadas.'
                              : isJa
                                ? 'メンバーのプロフィール閲覧、レビュー投稿、ギフト管理を行います。'
                                : 'Visit other members, read anime reviews, and manage Drive gifts.'
                          }
                          control={
                            <button
                              type="button"
                              data-testid="settings-open-community-hub"
                              onClick={() => {
                                onOpenChange(false);
                                onOpenCommunityHub();
                              }}
                              className="replay-primary-pill inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[12px] font-medium cursor-pointer"
                            >
                              <Users className="h-3.5 w-3.5" />
                              <span>
                                {isPt ? 'Abrir Comunidade' : isJa ? '開く' : 'Open Community'}
                              </span>
                            </button>
                          }
                        />
                      )}
                      {onPreviewGiftReveal && (
                        <SettingsRow
                          label={
                            isPt
                              ? 'Animação de recebimento de presente'
                              : isJa
                                ? 'ギフト開封アニメーションを確認'
                                : 'Gift reveal animation preview'
                          }
                          description={
                            isPt
                              ? 'Experimente como um amigo vê o presente quando você compartilha um anime do seu Drive.'
                              : isJa
                                ? 'Drive作品を贈られたときの開封演出をプレビューします。'
                                : 'Preview the Apple-style unwrap ceremony when receiving a gifted anime.'
                          }
                          control={
                            <button
                              type="button"
                              data-testid="settings-preview-gift-reveal"
                              onClick={() => {
                                onOpenChange(false);
                                onPreviewGiftReveal();
                              }}
                              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                            >
                              <Gift className="h-3.5 w-3.5 text-[var(--accent)]" />
                              <span>
                                {isPt ? 'Pré-visualizar' : isJa ? 'プレビュー' : 'Preview'}
                              </span>
                            </button>
                          }
                        />
                      )}
                    </SettingsGroup>
                  </>
                )}
              </>
            )}

            {activeTab === 'shortcuts' && (
              <SettingsGroup title={copy.shortcuts.groupTitle}>
                {[
                  { label: copy.shortcuts.openSettings, key: settingsShortcut },
                  { label: copy.shortcuts.quickLook, key: 'Space' },
                  { label: copy.shortcuts.spotlight, key: spotlightShortcut },
                  { label: copy.shortcuts.toggleSidebar, key: sidebarShortcut },
                ].map((row) => (
                  <SettingsRow
                    key={row.label}
                    label={row.label}
                    control={
                      <kbd className="inline-flex min-w-[28px] items-center justify-center rounded-[7px] border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--text-secondary)] tabular-nums">
                        {row.key}
                      </kbd>
                    }
                  />
                ))}
                <SettingsRow
                  label={copy.shortcuts.allShortcuts}
                  control={
                    <button
                      type="button"
                      onClick={() => {
                        onOpenChange(false);
                        onOpenKeyboardShortcuts();
                      }}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                    >
                      <Eye className="h-3.5 w-3.5 text-[var(--accent)]" />
                      <span>{copy.shortcuts.openFull}</span>
                    </button>
                  }
                />
              </SettingsGroup>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
