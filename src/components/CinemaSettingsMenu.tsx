import { memo, useEffect, useRef, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AudioWaveform,
  Check,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Crosshair,
  Gauge,
  Keyboard,
  Languages,
  ListVideo,
  Loader2,
  Minus,
  Plus,
  RotateCw,
  Subtitles,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { useI18n } from '@/src/hooks/useI18n';
import type { DriveAudioTrack } from '@/src/lib/google-drive';
import { APPLE_EASE } from '@/src/lib/motion';
import {
  APPLE_CAPTION_PRESETS,
  detectActiveCaptionPreset,
  type AppleCaptionPreset,
} from '@/src/lib/cinema-pro';
import {
  SEEK_INTERVAL_OPTIONS,
  SUBTITLE_COLOR_HEX_MAP,
  SUBTITLE_COLOR_OPTIONS,
  SUBTITLE_FONT_CSS_MAP,
  SUBTITLE_FONT_OPTIONS,
  SUBTITLE_POSITION_OPTIONS,
  SUBTITLE_SIZE_OPTIONS,
  SUBTITLE_STYLE_OPTIONS,
  formatMediaTrackLabel,
  type SeekIntervalSeconds,
  type SubtitleBottomPosition,
  type SubtitleFontFamily,
  type SubtitleFontSize,
  type SubtitleTextColor,
  type SubtitleVisualStyle,
} from '@/src/lib/player-prefs';
import { PLAYBACK_SPEEDS, type PlaybackSpeed } from '@/src/lib/player-utils';
import { getVisibleFocusableElements } from '@/src/lib/focus-trap';
import { cn } from '@/src/lib/utils';

export type SettingsMenuView = 'root' | 'audio' | 'subtitles' | 'speed' | 'seek';

export interface CinemaSubtitleOption {
  id: string;
  label: string;
  url: string;
  source: 'embedded' | 'sidecar' | 'external';
  language?: string | null;
  driveFileId?: string;
  rawText?: string;
  isForced?: boolean;
  isDefault?: boolean;
}

interface CinemaSettingsMenuProps {
  open: boolean;
  view: SettingsMenuView;
  onViewChange: (view: SettingsMenuView) => void;
  onClose: () => void;
  autoplayNext: boolean;
  onToggleAutoplay: () => void;
  playbackRate: PlaybackSpeed;
  onSelectPlaybackRate: (speed: PlaybackSpeed) => void;
  seekIntervalSeconds: SeekIntervalSeconds;
  onSelectSeekInterval: (seconds: SeekIntervalSeconds) => void;
  audioTracks: DriveAudioTrack[];
  selectedAudioStream: number | null;
  onSelectAudioStream: (streamIndex: number | null, label: string) => void;
  subtitleOptions: CinemaSubtitleOption[];
  activeSubtitleId: string | null;
  loadingSubtitles?: boolean;
  subtitleLoadError?: string | null;
  onRetrySubtitles?: () => void;
  hasBitmapOnlySubtitles: boolean;
  embeddedSubtitleStatus?: 'loading' | 'ready' | 'failed';
  onSelectSubtitle: (id: string | null, label: string) => void;
  subtitleSize: SubtitleFontSize;
  onSelectSubtitleSize: (size: SubtitleFontSize) => void;
  subtitleStyle: SubtitleVisualStyle;
  onSelectSubtitleStyle: (style: SubtitleVisualStyle) => void;
  subtitleFontFamily: SubtitleFontFamily;
  onSelectSubtitleFontFamily: (font: SubtitleFontFamily) => void;
  subtitleColor: SubtitleTextColor;
  onSelectSubtitleColor: (color: SubtitleTextColor) => void;
  subtitleBottomPosition: SubtitleBottomPosition;
  onSelectSubtitleBottomPosition: (pos: SubtitleBottomPosition) => void;
  subtitleOffsetSeconds: number;
  onAdjustSubtitleOffset: (deltaSeconds: number) => void;
  onResetSubtitleOffset: () => void;
  onRequestLoadSubtitleFile: () => void;
  canSwitchStreamMode: boolean;
  streamModeLabel: string;
  onToggleStreamMode: () => void;
  onOpenShortcuts: () => void;
  prefersReducedMotion: boolean;
  liveTranslateActive?: boolean;
  liveTranslatePairLabel?: string;
  liveTranslateStatusText?: string | null;
  liveTranslateError?: string | null;
  onToggleLiveTranslate?: () => void;
  onRetryLiveTranslate?: () => void;
  audioAssistedTranslation?: boolean;
  canUseAudioAssistedTranslation?: boolean;
  onToggleAudioAssistedTranslation?: () => void;
  onApplyCaptionPreset?: (preset: AppleCaptionPreset) => void;
  autoSyncBusy?: boolean;
  autoSyncStatus?: { tone: 'success' | 'warning' | 'error'; text: string } | null;
  canRunAutoSync?: boolean;
  onRunAutoSync?: () => void;
  onSnapSyncNow?: () => void;
}

interface SettingsNavRowProps {
  icon: ReactNode;
  label: string;
  value: string;
  valueHighlight?: boolean;
  valueTabular?: boolean;
  showChevron?: boolean;
  testId: string;
  onClick: () => void;
}

function SettingsNavRow({
  icon,
  label,
  value,
  valueHighlight = false,
  valueTabular = false,
  showChevron = true,
  testId,
  onClick,
}: SettingsNavRowProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      className="flex min-h-[44px] w-full items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-left text-[13px] text-white/92 transition-colors hover:bg-white/10 sm:min-h-[38px] cursor-pointer"
    >
      <span className="flex shrink-0 items-center gap-2.5">
        {icon}
        <span className="font-medium">{label}</span>
      </span>
      <span
        className={cn(
          'flex min-w-0 items-center gap-1 text-[12px] text-white/68',
          valueTabular && 'tabular-nums'
        )}
      >
        <span
          className={cn(
            'truncate max-w-[134px]',
            valueHighlight && 'text-white font-medium'
          )}
        >
          {value}
        </span>
        {showChevron && <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-75" />}
      </span>
    </button>
  );
}

interface SettingsSelectOptionProps {
  selected: boolean;
  label: string;
  tabular?: boolean;
  testId: string;
  onClick: () => void;
}

function SettingsSelectOption({
  selected,
  label,
  tabular = false,
  testId,
  onClick,
}: SettingsSelectOptionProps) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      data-testid={testId}
      className={cn(
        'flex min-h-[42px] w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-[13px] transition-colors sm:min-h-[36px] cursor-pointer',
        selected
          ? 'bg-[#0070E0] font-semibold text-white'
          : 'text-white/85 hover:bg-white/10'
      )}
    >
      <span className={cn('truncate', tabular && 'tabular-nums')}>{label}</span>
      {selected && <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2.5} />}
    </button>
  );
}

function getSettingsSubviewTitle(
  view: Exclude<SettingsMenuView, 'root'>,
  labels: {
    audioTrack: string;
    subtitles: string;
    playbackSpeed: string;
    seekInterval: string;
  }
): string {
  switch (view) {
    case 'audio':
      return labels.audioTrack;
    case 'subtitles':
      return labels.subtitles;
    case 'speed':
      return labels.playbackSpeed;
    case 'seek':
      return labels.seekInterval;
  }
}

export const CinemaSettingsMenu = memo(function CinemaSettingsMenu({
  open,
  view,
  onViewChange,
  onClose,
  autoplayNext,
  onToggleAutoplay,
  playbackRate,
  onSelectPlaybackRate,
  seekIntervalSeconds,
  onSelectSeekInterval,
  audioTracks,
  selectedAudioStream,
  onSelectAudioStream,
  subtitleOptions,
  activeSubtitleId,
  loadingSubtitles = false,
  subtitleLoadError = null,
  onRetrySubtitles,
  hasBitmapOnlySubtitles,
  embeddedSubtitleStatus = 'ready',
  onSelectSubtitle,
  subtitleSize,
  onSelectSubtitleSize,
  subtitleStyle,
  onSelectSubtitleStyle,
  subtitleFontFamily,
  onSelectSubtitleFontFamily,
  subtitleColor,
  onSelectSubtitleColor,
  subtitleBottomPosition,
  onSelectSubtitleBottomPosition,
  subtitleOffsetSeconds,
  onAdjustSubtitleOffset,
  onResetSubtitleOffset,
  onRequestLoadSubtitleFile,
  canSwitchStreamMode,
  streamModeLabel,
  onToggleStreamMode,
  onOpenShortcuts,
  prefersReducedMotion,
  liveTranslateActive = false,
  liveTranslatePairLabel,
  liveTranslateStatusText = null,
  liveTranslateError = null,
  onToggleLiveTranslate,
  onRetryLiveTranslate,
  audioAssistedTranslation = false,
  canUseAudioAssistedTranslation = false,
  onToggleAudioAssistedTranslation,
  onApplyCaptionPreset,
  autoSyncBusy = false,
  autoSyncStatus = null,
  canRunAutoSync = false,
  onRunAutoSync,
  onSnapSyncNow,
}: CinemaSettingsMenuProps) {
  const { locale, t } = useI18n();
  const popoverRef = useRef<HTMLDivElement | null>(null);

  // Keep keyboard focus inside the popover whenever it opens or switches subviews
  useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(() => {
      const container = popoverRef.current;
      if (!container) return;
      const focusables = getVisibleFocusableElements(container);
      focusables[0]?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open, view]);

  const activeAudioLabel = (() => {
    if (audioTracks.length === 0) return t.cinemaPlayer.audioDefault;
    if (selectedAudioStream === null) {
      return formatMediaTrackLabel(audioTracks[0], 0);
    }
    const idx = audioTracks.findIndex(
      (track) => track.streamIndex === selectedAudioStream
    );
    if (idx >= 0) return formatMediaTrackLabel(audioTracks[idx], idx);
    return t.cinemaPlayer.audioDefault;
  })();

  const activeSubtitleLabel = (() => {
    if (!activeSubtitleId) return t.cinemaPlayer.subtitlesOff;
    const match = subtitleOptions.find((opt) => opt.id === activeSubtitleId);
    return match ? match.label : t.cinemaPlayer.subtitlesOff;
  })();

  const speedLabel =
    playbackRate === 1
      ? `1× (${t.cinemaPlayer.speedOptionNormal})`
      : `${playbackRate}×`;

  const subtitleSizeLabel = (size: SubtitleFontSize) => {
    if (size === 'small') return t.cinemaPlayer.subtitleSizeSmall;
    if (size === 'large') return t.cinemaPlayer.subtitleSizeLarge;
    if (size === 'xlarge') return 'XL';
    return t.cinemaPlayer.subtitleSizeMedium;
  };

  const subtitleStyleLabel = (style: SubtitleVisualStyle) => {
    if (style === 'outline') {
      return locale === 'en' ? 'Outline' : locale === 'ja' ? '縁取り' : 'Contorno';
    }
    if (style === 'glass') return t.cinemaPlayer.subtitleStyleGlass;
    if (style === 'high-contrast') return t.cinemaPlayer.subtitleStyleHighContrast;
    return t.cinemaPlayer.subtitleStyleShadow;
  };

  const subtitleFontLabel = (font: SubtitleFontFamily) => {
    if (font === 'rounded') return locale === 'ja' ? '丸ゴシック' : 'Rounded';
    if (font === 'serif') return locale === 'ja' ? '明朝' : 'Serif';
    if (font === 'cinema') return locale === 'ja' ? 'シネマ' : 'Cinema';
    if (font === 'mono') return locale === 'ja' ? '等幅' : 'Mono';
    return 'SF Pro';
  };

  const subtitlePositionLabel = (pos: SubtitleBottomPosition) => {
    if (pos === 'low') {
      return locale === 'en' ? 'Low' : locale === 'ja' ? '低' : 'Baixa';
    }
    if (pos === 'high') {
      return locale === 'en' ? 'High' : locale === 'ja' ? '高' : 'Alta';
    }
    return locale === 'ja' ? '標準' : 'Normal';
  };

  const subtitleFontHeading =
    locale === 'en' ? 'Font' : locale === 'ja' ? 'フォント' : 'Tipografia';
  const subtitleColorHeading =
    locale === 'en' ? 'Color' : locale === 'ja' ? '色' : 'Cor';
  const subtitlePositionHeading =
    locale === 'en' ? 'Position' : locale === 'ja' ? '位置' : 'Posição';

  const formattedOffset =
    subtitleOffsetSeconds === 0
      ? '0.00s'
      : `${subtitleOffsetSeconds > 0 ? '+' : ''}${subtitleOffsetSeconds.toFixed(2)}s`;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={popoverRef}
          role="dialog"
          aria-label={t.cinemaPlayer.settingsTitle}
          data-cinema-control="true"
          data-testid="cinema-settings-popover"
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.97 }}
          animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.97 }}
          transition={
            prefersReducedMotion
              ? { duration: 0.01 }
              : { duration: 0.16, ease: APPLE_EASE }
          }
          className="replay-cinema-popover replay-popover-scroll overscroll-contain origin-bottom-right fixed inset-x-3 bottom-3 z-40 max-h-[72dvh] overflow-y-auto rounded-2xl p-1.5 text-white sm:absolute sm:inset-auto sm:right-0 sm:bottom-[54px] sm:z-30 sm:w-[316px] sm:max-h-[min(480px,calc(100dvh-250px))]"
        >
          {/* Mobile sheet grab handle */}
          <div className="mx-auto mb-1.5 mt-1 h-1 w-9 rounded-full bg-white/25 sm:hidden" />

          {view === 'root' ? (
            <div className="space-y-0.5">
              <div className="flex items-center justify-between px-2.5 py-1.5">
                <p className="text-[11.5px] font-semibold text-white/55">
                  {t.cinemaPlayer.settingsTitle}
                </p>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={t.updater.close}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-full text-white/65 hover:bg-white/12 hover:text-white sm:hidden cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Autoplay Next Switch */}
              <button
                type="button"
                role="switch"
                aria-checked={autoplayNext}
                onClick={onToggleAutoplay}
                data-testid="cinema-autoplay-toggle"
                className="flex min-h-[44px] w-full items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-left text-[13px] text-white/92 transition-colors hover:bg-white/10 sm:min-h-[38px] cursor-pointer"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <ListVideo className="h-4 w-4 shrink-0 text-white/65" strokeWidth={1.9} />
                  <span className="truncate font-medium">
                    {t.cinemaPlayer.autoplayNext}
                  </span>
                </span>
                <span
                  aria-hidden="true"
                  className={cn(
                    'relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full transition-colors duration-150',
                    autoplayNext ? 'bg-[#0A84FF]' : 'bg-white/22'
                  )}
                >
                  <span
                    className={cn(
                      'inline-block h-[18px] w-[18px] rounded-full bg-white shadow-sm transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]',
                      autoplayNext ? 'translate-x-[18px]' : 'translate-x-[2px]'
                    )}
                  />
                </span>
              </button>

              {/* Audio Track */}
              <SettingsNavRow
                icon={<Volume2 className="h-4 w-4 text-white/65" strokeWidth={1.9} />}
                label={t.cinemaPlayer.audioTrack}
                value={activeAudioLabel}
                testId="cinema-settings-audio-row"
                onClick={() => onViewChange('audio')}
              />

              {/* Subtitles / CC */}
              <SettingsNavRow
                icon={<Subtitles className="h-4 w-4 text-white/65" strokeWidth={1.9} />}
                label={t.cinemaPlayer.subtitles}
                value={activeSubtitleLabel}
                valueHighlight={Boolean(activeSubtitleId)}
                testId="cinema-settings-subtitles-row"
                onClick={() => onViewChange('subtitles')}
              />

              {/* Playback Speed */}
              <SettingsNavRow
                icon={<Gauge className="h-4 w-4 text-white/65" strokeWidth={1.9} />}
                label={t.cinemaPlayer.playbackSpeed}
                value={speedLabel}
                valueTabular
                testId="cinema-settings-speed-row"
                onClick={() => onViewChange('speed')}
              />

              {/* Seek Interval */}
              <SettingsNavRow
                icon={<RotateCw className="h-4 w-4 text-white/65" strokeWidth={1.9} />}
                label={t.cinemaPlayer.seekInterval}
                value={`±${seekIntervalSeconds}s`}
                valueTabular
                testId="cinema-settings-seek-row"
                onClick={() => onViewChange('seek')}
              />

              <div className="my-1 border-t border-white/10" />

              {/* Stream Mode Switcher (Drive episodes) */}
              {canSwitchStreamMode && (
                <SettingsNavRow
                  icon={<Cloud className="h-4 w-4 text-white/65" strokeWidth={1.9} />}
                  label={t.cinemaPlayer.streamMode}
                  value={streamModeLabel}
                  showChevron={false}
                  testId="cinema-settings-stream-mode-row"
                  onClick={() => {
                    onToggleStreamMode();
                    onClose();
                  }}
                />
              )}

              {/* Keyboard Shortcuts Sheet trigger */}
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenShortcuts();
                }}
                data-testid="cinema-settings-shortcuts-row"
                className="hidden sm:flex min-h-[38px] w-full items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-left text-[13px] text-white/92 transition-colors hover:bg-white/10 cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <Keyboard className="h-4 w-4 text-white/65" strokeWidth={1.9} />
                  <span className="font-medium">{t.cinemaPlayer.shortcutsTitle}</span>
                </span>
                <kbd className="rounded border border-white/16 bg-white/10 px-1.5 py-0.5 text-[11px] font-semibold text-white/75">
                  ?
                </kbd>
              </button>
            </div>
          ) : (
            <div className="space-y-1">
              {/* Submenu Header */}
              <button
                type="button"
                onClick={() => onViewChange('root')}
                data-testid="cinema-settings-back"
                className="flex min-h-[40px] w-full items-center gap-1.5 rounded-xl border-b border-white/10 px-2 py-1.5 text-left text-[12.5px] font-semibold text-white/90 hover:bg-white/10 sm:min-h-[34px] cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4 text-white/70" />
                <span>{getSettingsSubviewTitle(view, t.cinemaPlayer)}</span>
              </button>

              {/* Audio Submenu */}
              {view === 'audio' && (
                <div className="space-y-0.5 pt-0.5">
                  {audioTracks.length <= 1 ? (
                    <div className="rounded-xl px-2.5 py-2.5 text-[12.5px] text-white/65">
                      <p className="font-medium text-white/85">{activeAudioLabel}</p>
                      <p className="mt-0.5 text-[11.5px] text-white/50">
                        {t.cinemaPlayer.audioUnavailable}
                      </p>
                    </div>
                  ) : (
                    audioTracks.map((track, idx) => {
                      const label = formatMediaTrackLabel(track, idx);
                      const isSelected =
                        selectedAudioStream === null
                          ? idx === 0
                          : selectedAudioStream === track.streamIndex;
                      return (
                        <SettingsSelectOption
                          key={track.streamIndex}
                          selected={isSelected}
                          label={label}
                          testId={`cinema-audio-option-${track.streamIndex}`}
                          onClick={() => {
                            onSelectAudioStream(track.streamIndex, label);
                            onClose();
                          }}
                        />
                      );
                    })
                  )}
                </div>
              )}

              {/* Subtitles Submenu */}
              {view === 'subtitles' && (
                <div className="space-y-1.5 pt-0.5">
                  <div className="space-y-0.5">
                    <SettingsSelectOption
                      selected={activeSubtitleId === null}
                      label={t.cinemaPlayer.subtitlesOff}
                      testId="cinema-subtitle-option-off"
                      onClick={() => {
                        onSelectSubtitle(null, t.cinemaPlayer.subtitlesOff);
                      }}
                    />

                    {subtitleOptions.map((option) => (
                      <SettingsSelectOption
                        key={option.id}
                        selected={activeSubtitleId === option.id}
                        label={option.label}
                        testId={`cinema-subtitle-option-${option.id}`}
                        onClick={() => {
                          onSelectSubtitle(option.id, option.label);
                        }}
                      />
                    ))}

                    {loadingSubtitles && activeSubtitleId && (
                      <p
                        data-testid="cinema-subtitle-loading"
                        className="px-2.5 py-1 text-[11px] text-[#409CFF]"
                      >
                        {locale === 'en'
                          ? 'Extracting subtitles…'
                          : locale === 'ja'
                            ? '字幕を抽出中…'
                            : 'Extraindo legendas…'}
                      </p>
                    )}

                    {subtitleLoadError && activeSubtitleId && !loadingSubtitles && (
                      <div
                        data-testid="cinema-subtitle-error"
                        className="mt-1 flex items-start justify-between gap-2 px-2.5 py-1"
                      >
                        <p className="text-[11px] leading-snug text-[#FF6961]">
                          {subtitleLoadError}
                        </p>
                        {onRetrySubtitles && (
                          <button
                            type="button"
                            onClick={onRetrySubtitles}
                            data-testid="cinema-subtitle-retry"
                            className="shrink-0 rounded-full bg-white/14 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-white/24 cursor-pointer"
                          >
                            {locale === 'en'
                              ? 'Retry'
                              : locale === 'ja'
                                ? '再読込'
                                : 'Recarregar'}
                          </button>
                        )}
                      </div>
                    )}

                    {subtitleOptions.length === 0 && (
                      <p className="px-2.5 py-1 text-[11.5px] text-white/50">
                        {hasBitmapOnlySubtitles
                          ? t.cinemaPlayer.bitmapSubtitleNote
                          : embeddedSubtitleStatus === 'loading'
                            ? t.cinemaPlayer.subtitlesSearching
                            : embeddedSubtitleStatus === 'failed'
                              ? t.cinemaPlayer.subtitlesUnreadable
                              : t.cinemaPlayer.subtitlesUnavailable}
                      </p>
                    )}

                    {subtitleOptions.length === 0 &&
                      embeddedSubtitleStatus === 'failed' &&
                      onRetrySubtitles && (
                        <button
                          type="button"
                          onClick={onRetrySubtitles}
                          data-testid="cinema-subtitle-probe-retry"
                          className="mx-2.5 mt-1 rounded-full bg-white/14 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-white/24 cursor-pointer"
                        >
                          {t.cinemaPlayer.retrySubtitles}
                        </button>
                      )}
                  </div>

                  {/* Simultaneous Subtitle Translation Control */}
                  {activeSubtitleId && onToggleLiveTranslate && (
                    <div className="border-t border-white/10 pt-1.5">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={liveTranslateActive}
                        onClick={onToggleLiveTranslate}
                        data-testid="cinema-subtitle-live-translate-toggle"
                        className="flex min-h-[44px] w-full items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left text-white/92 hover:bg-white/10 active:scale-[0.985] transition-[background-color,transform] duration-150 sm:min-h-[38px] cursor-pointer"
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <Languages
                            className={cn(
                              'h-4 w-4 shrink-0 transition-colors duration-150',
                              liveTranslateActive ? 'text-[#409CFF]' : 'text-white/65'
                            )}
                            strokeWidth={1.9}
                          />
                          <span className="min-w-0">
                            <span className="block truncate text-[13px] font-medium">
                              {locale === 'en'
                                ? 'Live AI translation'
                                : locale === 'ja'
                                  ? '同時 AI 翻訳'
                                  : 'Tradução simultânea'}
                            </span>
                            {(liveTranslateStatusText || liveTranslatePairLabel) && (
                              <span className="block truncate text-[11px] text-white/58 tabular-nums">
                                {liveTranslateStatusText || liveTranslatePairLabel}
                              </span>
                            )}
                          </span>
                        </span>
                        <span
                          aria-hidden="true"
                          className={cn(
                            'relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full transition-colors duration-150',
                            liveTranslateActive ? 'bg-[#0A84FF]' : 'bg-white/22'
                          )}
                        >
                          <span
                            className={cn(
                              'inline-block h-[18px] w-[18px] rounded-full bg-white shadow-sm transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]',
                              liveTranslateActive ? 'translate-x-[18px]' : 'translate-x-[2px]'
                            )}
                          />
                        </span>
                      </button>
                      {liveTranslateActive && onToggleAudioAssistedTranslation && (
                        <button
                          type="button"
                          role="switch"
                          aria-checked={audioAssistedTranslation}
                          onClick={onToggleAudioAssistedTranslation}
                          data-testid="cinema-subtitle-audio-assist-toggle"
                          className="mt-1 flex min-h-[44px] w-full items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left text-white/90 hover:bg-white/10 active:scale-[0.985] transition-[background-color,transform] duration-150 sm:min-h-[38px] cursor-pointer"
                        >
                          <span className="flex min-w-0 items-center gap-2.5">
                            <AudioWaveform
                              className={cn(
                                'h-4 w-4 shrink-0 transition-colors duration-150',
                                audioAssistedTranslation ? 'text-[#409CFF]' : 'text-white/60'
                              )}
                              strokeWidth={1.9}
                            />
                            <span className="min-w-0">
                              <span className="block truncate text-[12.5px] font-medium">
                                {locale === 'en'
                                  ? 'Listen to audio (AI + Gender)'
                                  : locale === 'ja'
                                    ? '音声を参照 (AI・性別補正)'
                                    : 'Ouvir áudio original (IA + Gênero)'}
                              </span>
                              <span className="block truncate text-[10.5px] text-white/55">
                                {canUseAudioAssistedTranslation
                                  ? locale === 'en'
                                    ? 'Uses Japanese voice & cast for gender'
                                    : locale === 'ja'
                                      ? '日本語音声とキャスト情報で口調を補正'
                                      : 'Usa voz japonesa + elenco para gênero'
                                  : locale === 'en'
                                    ? 'Applies automatically on Drive streams'
                                    : locale === 'ja'
                                      ? 'Drive ストリーム再生時に自動適用'
                                      : 'Ativa automaticamente em streams Drive'}
                              </span>
                            </span>
                          </span>
                          <span
                            aria-hidden="true"
                            className={cn(
                              'relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full transition-colors duration-150',
                              audioAssistedTranslation ? 'bg-[#0A84FF]' : 'bg-white/22'
                            )}
                          >
                            <span
                              className={cn(
                                'inline-block h-[18px] w-[18px] rounded-full bg-white shadow-sm transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]',
                                audioAssistedTranslation
                                  ? 'translate-x-[18px]'
                                  : 'translate-x-[2px]'
                              )}
                            />
                          </span>
                        </button>
                      )}
                      {liveTranslateError && (
                        <div className="mt-1.5 flex items-start justify-between gap-2 px-2.5">
                          <p className="text-[11px] leading-snug text-[#FF6961]">
                            {liveTranslateError}
                          </p>
                          {onRetryLiveTranslate && (
                            <button
                              type="button"
                              onClick={onRetryLiveTranslate}
                              data-testid="cinema-subtitle-live-translate-retry"
                              className="shrink-0 rounded-full bg-white/14 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-white/24 cursor-pointer"
                            >
                              {locale === 'en'
                                ? 'Retry'
                                : locale === 'ja'
                                  ? '再試行'
                                  : 'Tentar'}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Apple TV Caption Presets + Miniature Live Preview */}
                  {onApplyCaptionPreset && (() => {
                    const activePresetId = detectActiveCaptionPreset({
                      subtitleSize,
                      subtitleStyle,
                      subtitleFontFamily,
                      subtitleColor,
                      subtitleBottomPosition,
                    });
                    const previewSample =
                      locale === 'pt-BR'
                        ? '“A jornada importa tanto quanto o destino.”'
                        : locale === 'ja'
                          ? '「旅そのものが目的地と同じくらい大切だ。」'
                          : '“The journey matters as much as the destination.”';
                    const presetsHeading =
                      locale === 'pt-BR'
                        ? 'Estilos Apple TV'
                        : locale === 'ja'
                          ? 'Apple TV 字幕プリセット'
                          : 'Apple TV Styles';
                    const previewSizeClass =
                      subtitleSize === 'small'
                        ? 'text-[11px]'
                        : subtitleSize === 'large'
                          ? 'text-[13.5px]'
                          : subtitleSize === 'xlarge'
                            ? 'text-[15px]'
                            : 'text-[12px]';
                    const previewBoxClass =
                      subtitleStyle === 'glass'
                        ? 'rounded-lg bg-black/58 backdrop-blur-md px-2.5 py-1 border border-white/15'
                        : subtitleStyle === 'high-contrast'
                          ? 'rounded-md bg-black/92 px-2.5 py-1'
                          : subtitleStyle === 'outline'
                            ? '[text-shadow:-1px_-1px_0_#000,1px_-1px_0_#000,-1px_1px_0_#000,1px_1px_0_#000]'
                            : '[text-shadow:0_1px_5px_rgba(0,0,0,0.95)]';
                    return (
                      <div className="border-t border-white/10 pt-2 px-1 space-y-2">
                        <div className="flex items-center justify-between px-1.5">
                          <p className="text-[11px] font-semibold text-white/55">
                            {presetsHeading}
                          </p>
                          {activePresetId === null && (
                            <span className="text-[10.5px] font-medium text-white/45">
                              {locale === 'pt-BR'
                                ? 'Personalizado'
                                : locale === 'ja'
                                  ? 'カスタム'
                                  : 'Custom'}
                            </span>
                          )}
                        </div>

                        <div
                          data-testid="cinema-caption-live-preview"
                          className="relative flex h-[56px] w-full items-center justify-center overflow-hidden rounded-[10px] border border-white/10 bg-[#121215] px-3 text-center"
                        >
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_25%_15%,rgba(255,255,255,0.1),transparent_60%)]"
                          />
                          <span
                            style={{
                              fontFamily: SUBTITLE_FONT_CSS_MAP[subtitleFontFamily],
                              color: SUBTITLE_COLOR_HEX_MAP[subtitleColor],
                            }}
                            className={cn(
                              'relative z-10 line-clamp-2 font-medium leading-tight transition-[color,background-color,opacity,font-size] duration-150',
                              previewSizeClass,
                              previewBoxClass
                            )}
                          >
                            {previewSample}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-1">
                          {APPLE_CAPTION_PRESETS.map((preset) => {
                            const active = activePresetId === preset.id;
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                aria-pressed={active}
                                data-testid={`cinema-caption-preset-${preset.id}`}
                                onClick={() => onApplyCaptionPreset(preset)}
                                className={cn(
                                  'flex items-center justify-between gap-1.5 rounded-[9px] px-2.5 py-1.5 text-left text-[11.5px] font-medium transition-colors cursor-pointer last:odd:col-span-2',
                                  active
                                    ? 'bg-[#0070E0] text-white font-semibold'
                                    : 'bg-white/[0.08] text-white/80 hover:bg-white/14 hover:text-white'
                                )}
                              >
                                <span className="truncate">
                                  {preset.labels[locale]}
                                </span>
                                {active && (
                                  <Check className="h-3 w-3 shrink-0" strokeWidth={2.6} />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Subtitle Size */}
                  <div className="border-t border-white/10 pt-2 px-1">
                    <p className="px-1.5 pb-1.5 text-[11px] font-semibold text-white/55">
                      {t.cinemaPlayer.subtitleSize}
                    </p>
                    <div className="grid grid-cols-4 gap-0.5 rounded-[10px] bg-white/[0.08] p-[3px]">
                      {SUBTITLE_SIZE_OPTIONS.map((size) => {
                        const active = subtitleSize === size;
                        return (
                          <button
                            key={size}
                            type="button"
                            aria-pressed={active}
                            onClick={() => onSelectSubtitleSize(size)}
                            data-testid={`cinema-subtitle-size-${size}`}
                            className={cn(
                              'rounded-[7.5px] py-1.5 text-[11.5px] font-medium transition-[background-color,color,box-shadow,transform] duration-150 active:scale-[0.97] cursor-pointer',
                              active
                                ? 'bg-white/22 text-white shadow-[0_1px_3px_rgba(0,0,0,0.35),inset_0_0.5px_0_rgba(255,255,255,0.22)]'
                                : 'text-white/70 hover:bg-white/8 hover:text-white'
                            )}
                          >
                            {subtitleSizeLabel(size)}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Subtitle Font Family & Color (Makimono-grade legibility customization) */}
                  <div className="px-1 space-y-2">
                    <div>
                      <p className="px-1.5 pb-1 text-[11px] font-semibold text-white/55">
                        {subtitleFontHeading}
                      </p>
                      <div className="grid grid-cols-5 gap-0.5 rounded-[10px] bg-white/[0.08] p-[3px]">
                        {SUBTITLE_FONT_OPTIONS.map((font) => {
                          const active = subtitleFontFamily === font;
                          return (
                            <button
                              key={font}
                              type="button"
                              aria-pressed={active}
                              onClick={() => onSelectSubtitleFontFamily(font)}
                              data-testid={`cinema-subtitle-font-${font}`}
                              className={cn(
                                'rounded-[7.5px] py-1 text-[10.5px] font-medium transition-[background-color,color,box-shadow,transform] duration-150 active:scale-[0.97] cursor-pointer truncate px-1',
                                active
                                  ? 'bg-white/22 text-white shadow-[0_1px_3px_rgba(0,0,0,0.35),inset_0_0.5px_0_rgba(255,255,255,0.22)]'
                                  : 'text-white/70 hover:bg-white/8 hover:text-white'
                              )}
                            >
                              {subtitleFontLabel(font)}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <p className="px-1.5 pb-1 text-[11px] font-semibold text-white/55">
                          {subtitleColorHeading}
                        </p>
                        <div className="flex items-center gap-0.5 rounded-[10px] bg-white/[0.08] p-[3px]">
                          {SUBTITLE_COLOR_OPTIONS.map((color) => {
                            const active = subtitleColor === color;
                            return (
                              <button
                                key={color}
                                type="button"
                                aria-label={color}
                                aria-pressed={active}
                                onClick={() => onSelectSubtitleColor(color)}
                                data-testid={`cinema-subtitle-color-${color}`}
                                className={cn(
                                  'flex flex-1 items-center justify-center rounded-[7.5px] py-1.5 transition-[background-color,box-shadow,transform] duration-150 active:scale-[0.97] cursor-pointer',
                                  active
                                    ? 'bg-white/22 shadow-[0_1px_3px_rgba(0,0,0,0.35),inset_0_0.5px_0_rgba(255,255,255,0.22)]'
                                    : 'hover:bg-white/8'
                                )}
                              >
                                <span
                                  className={cn(
                                    'h-3.5 w-3.5 rounded-full border border-black/35',
                                    active && 'ring-2 ring-[#0A84FF] ring-offset-1 ring-offset-black/40'
                                  )}
                                  style={{ backgroundColor: SUBTITLE_COLOR_HEX_MAP[color] }}
                                />
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <div>
                        <p className="px-1.5 pb-1 text-[11px] font-semibold text-white/55">
                          {subtitlePositionHeading}
                        </p>
                        <div className="grid grid-cols-3 gap-0.5 rounded-[10px] bg-white/[0.08] p-[3px]">
                          {SUBTITLE_POSITION_OPTIONS.map((pos) => {
                            const active = subtitleBottomPosition === pos;
                            return (
                              <button
                                key={pos}
                                type="button"
                                aria-pressed={active}
                                onClick={() => onSelectSubtitleBottomPosition(pos)}
                                data-testid={`cinema-subtitle-pos-${pos}`}
                                className={cn(
                                  'rounded-[7.5px] py-1 text-[10.5px] font-medium transition-[background-color,color,box-shadow,transform] duration-150 active:scale-[0.97] cursor-pointer',
                                  active
                                    ? 'bg-white/22 text-white shadow-[0_1px_3px_rgba(0,0,0,0.35),inset_0_0.5px_0_rgba(255,255,255,0.22)]'
                                    : 'text-white/70 hover:bg-white/8 hover:text-white'
                                )}
                              >
                                {subtitlePositionLabel(pos)}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Subtitle Visual Style */}
                  <div className="px-1">
                    <p className="px-1.5 pb-1.5 text-[11px] font-semibold text-white/55">
                      {t.cinemaPlayer.subtitleStyle}
                    </p>
                    <div className="grid grid-cols-2 gap-0.5 rounded-[10px] bg-white/[0.08] p-[3px]">
                      {SUBTITLE_STYLE_OPTIONS.map((style) => {
                        const active = subtitleStyle === style;
                        return (
                          <button
                            key={style}
                            type="button"
                            aria-pressed={active}
                            onClick={() => onSelectSubtitleStyle(style)}
                            data-testid={`cinema-subtitle-style-${style}`}
                            className={cn(
                              'rounded-[7.5px] py-1.5 text-[11.5px] font-medium transition-[background-color,color,box-shadow,transform] duration-150 active:scale-[0.97] cursor-pointer',
                              active
                                ? 'bg-white/22 text-white shadow-[0_1px_3px_rgba(0,0,0,0.35),inset_0_0.5px_0_rgba(255,255,255,0.22)]'
                                : 'text-white/70 hover:bg-white/8 hover:text-white'
                            )}
                          >
                            {subtitleStyleLabel(style)}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Subtitle Auto-Sync + 1-Tap Snap + Manual Offset (-15s .. +15s) */}
                  {activeSubtitleId && (
                    <div className="px-1 pt-0.5 space-y-2">
                      <div className="flex items-center justify-between px-1.5">
                        <p className="text-[11px] font-semibold text-white/55">
                          {t.cinemaPlayer.subtitleOffset}
                        </p>
                        {subtitleOffsetSeconds !== 0 && (
                          <button
                            type="button"
                            onClick={onResetSubtitleOffset}
                            className="text-[11px] font-medium text-[#409CFF] hover:underline cursor-pointer"
                          >
                            {t.cinemaPlayer.subtitleOffsetReset}
                          </button>
                        )}
                      </div>

                      {(onRunAutoSync || onSnapSyncNow) && (
                        <div className="grid grid-cols-2 gap-1.5">
                          {onRunAutoSync && (
                            <button
                              type="button"
                              disabled={autoSyncBusy || !canRunAutoSync}
                              onClick={onRunAutoSync}
                              data-testid="cinema-subtitle-autosync-button"
                              title={
                                locale === 'pt-BR'
                                  ? 'Analisa as vozes do áudio (FFT + VAD) para sincronizar a legenda automaticamente'
                                  : 'Analyzes speech waveform (FFT + VAD) to automatically align subtitles'
                              }
                              className={cn(
                                'inline-flex h-8.5 items-center justify-center gap-1.5 rounded-[10px] px-2.5 text-[11.5px] font-semibold transition-[background-color,opacity,transform] duration-150 active:scale-[0.97]',
                                canRunAutoSync && !autoSyncBusy
                                  ? 'bg-[#0070E0] text-white hover:bg-[#005EC4] cursor-pointer shadow-[0_1px_4px_rgba(0,112,224,0.38)]'
                                  : 'bg-white/[0.08] text-white/55 cursor-not-allowed'
                              )}
                            >
                              {autoSyncBusy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                              ) : (
                                <AudioWaveform className="h-3.5 w-3.5 shrink-0" />
                              )}
                              <span className="truncate">
                                {autoSyncBusy
                                  ? locale === 'pt-BR'
                                    ? 'Analisando…'
                                    : locale === 'ja'
                                      ? '解析中…'
                                      : 'Analyzing…'
                                  : 'Auto Sync'}
                              </span>
                            </button>
                          )}

                          {onSnapSyncNow && (
                            <button
                              type="button"
                              disabled={autoSyncBusy}
                              onClick={onSnapSyncNow}
                              data-testid="cinema-subtitle-snapsync-button"
                              title={
                                locale === 'pt-BR'
                                  ? 'Alinha a fala mais próxima ao segundo atual em 1 clique'
                                  : 'Snaps nearest dialogue cue to the current playhead'
                              }
                              className="inline-flex h-8.5 items-center justify-center gap-1.5 rounded-[10px] bg-white/[0.1] px-2.5 text-[11.5px] font-medium text-white/90 hover:bg-white/[0.16] active:scale-[0.97] disabled:opacity-50 transition-[background-color,transform] duration-150 cursor-pointer"
                            >
                              <Crosshair className="h-3.5 w-3.5 shrink-0 text-white/75" />
                              <span className="truncate">
                                {locale === 'pt-BR'
                                  ? 'Alinhar agora'
                                  : locale === 'ja'
                                    ? '今すぐ同期'
                                    : 'Snap now'}
                              </span>
                            </button>
                          )}
                        </div>
                      )}

                      {autoSyncStatus && (
                        <p
                          data-testid="cinema-subtitle-autosync-status"
                          className={cn(
                            'px-1.5 text-[11px] leading-snug',
                            autoSyncStatus.tone === 'success'
                              ? 'text-[#30D158]'
                              : autoSyncStatus.tone === 'warning'
                                ? 'text-white/65'
                                : 'text-[#FF6961]'
                          )}
                        >
                          {autoSyncStatus.text}
                        </p>
                      )}

                      <div className="flex items-center justify-between gap-1.5 rounded-[10px] bg-white/[0.08] p-[3px]">
                        <button
                          type="button"
                          onClick={() => onAdjustSubtitleOffset(-0.25)}
                          data-testid="cinema-subtitle-offset-minus"
                          className="inline-flex h-8 w-10 items-center justify-center rounded-[7.5px] text-white/85 hover:bg-white/14 active:scale-[0.95] transition-[background-color,transform] duration-150 cursor-pointer"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span
                          data-testid="cinema-subtitle-offset-value"
                          className="text-[12.5px] font-semibold text-white tabular-nums"
                        >
                          {formattedOffset}
                        </span>
                        <button
                          type="button"
                          onClick={() => onAdjustSubtitleOffset(0.25)}
                          data-testid="cinema-subtitle-offset-plus"
                          className="inline-flex h-8 w-10 items-center justify-center rounded-[7.5px] text-white/85 hover:bg-white/14 active:scale-[0.95] transition-[background-color,transform] duration-150 cursor-pointer"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* External .srt / .vtt loader */}
                  <div className="border-t border-white/10 pt-1.5">
                    <button
                      type="button"
                      onClick={onRequestLoadSubtitleFile}
                      data-testid="cinema-load-subtitle-button"
                      className="flex min-h-[42px] w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[12.5px] font-medium text-white/90 transition-colors hover:bg-white/12 sm:min-h-[36px] cursor-pointer"
                    >
                      <Upload className="h-4 w-4 text-white/70" strokeWidth={1.9} />
                      <span>{t.cinemaPlayer.loadSubtitleFile}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Playback Speed Submenu */}
              {view === 'speed' && (
                <div className="space-y-0.5 pt-0.5">
                  {PLAYBACK_SPEEDS.map((speed) => (
                    <SettingsSelectOption
                      key={speed}
                      selected={playbackRate === speed}
                      label={
                        speed === 1
                          ? `${speed}× (${t.cinemaPlayer.speedOptionNormal})`
                          : `${speed}×`
                      }
                      tabular
                      testId={`cinema-speed-option-${speed}`}
                      onClick={() => {
                        onSelectPlaybackRate(speed);
                        onClose();
                      }}
                    />
                  ))}
                </div>
              )}

              {/* Seek Interval Submenu */}
              {view === 'seek' && (
                <div className="space-y-0.5 pt-0.5">
                  {SEEK_INTERVAL_OPTIONS.map((seconds) => (
                    <SettingsSelectOption
                      key={seconds}
                      selected={seekIntervalSeconds === seconds}
                      label={`±${seconds}s`}
                      tabular
                      testId={`cinema-seek-option-${seconds}`}
                      onClick={() => {
                        onSelectSeekInterval(seconds);
                        onClose();
                      }}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
});
