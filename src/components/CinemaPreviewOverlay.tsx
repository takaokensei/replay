import { Suspense, useMemo, type ComponentType } from 'react';
import { extractMalIdFromExternalId } from '@/src/lib/anime-details-cache';
import { getItemMediaType, type GameItem } from '@/src/lib/games-logic';
import type { CinemaEpisodeItem } from '@/src/components/AnimeCinemaPlayer';

interface CinemaPreviewOverlayProps {
  open: boolean;
  onClose: () => void;
  games: GameItem[];
  profileId: string;
  isPt: boolean;
  PlayerComponent: ComponentType<{
    open: boolean;
    onClose: () => void;
    animeTitle: string;
    malId: number;
    coverUrl: string | null;
    episodes: CinemaEpisodeItem[];
    activeEpisode: CinemaEpisodeItem;
    onSelectEpisode: (ep: CinemaEpisodeItem) => void;
    driveAccessToken: string | null;
    profileId: string;
    episodesWatched: number;
    totalEpisodes: number | null;
    onMarkEpisodeWatched: (ep: number) => void;
  }>;
}

/**
 * Self-contained preview fixture wrapper for `/?cinemaPreview=1`, keeping
 * demo episode definitions and MAL ID parsing out of `App.tsx`.
 */
export function CinemaPreviewOverlay({
  open,
  onClose,
  games,
  profileId,
  isPt,
  PlayerComponent,
}: CinemaPreviewOverlayProps) {
  const sampleAnime = useMemo(
    () => games.find((g) => getItemMediaType(g) === 'anime') ?? games[0] ?? null,
    [games]
  );

  const malId = useMemo(() => {
    const mid = sampleAnime
      ? extractMalIdFromExternalId(sampleAnime.externalId)
      : null;
    return mid ? Number(mid) : 52991;
  }, [sampleAnime]);

  const previewEpisodes = useMemo<CinemaEpisodeItem[]>(() => {
    const title = sampleAnime?.title ?? 'Sousou no Frieren';
    return [
      {
        id: 'preview-ep-01',
        name: `${title} - Episódio 01.mkv`,
        source: 'local',
        sizeBytes: 1_180_000_000,
        episodeNumber: 1,
        previewDurationSeconds: 1440,
        previewInitialSeconds: 98,
        previewSubtitleLine: isPt
          ? '“A jornada importa tanto quanto o destino.”'
          : '“The journey matters just as much as the destination.”',
      },
      {
        id: 'preview-ep-02',
        name: `${title} - Episódio 02.mkv`,
        source: 'local',
        sizeBytes: 1_210_000_000,
        episodeNumber: 2,
        previewDurationSeconds: 1440,
        previewInitialSeconds: 1350,
        previewSubtitleLine: isPt
          ? '“Até nos momentos silenciosos, a memória permanece.”'
          : '“Even in quiet moments, the memory remains.”',
      },
    ];
  }, [isPt, sampleAnime?.title]);

  if (!open) return null;

  return (
    <Suspense fallback={null}>
      <PlayerComponent
        open={open}
        onClose={onClose}
        animeTitle={sampleAnime?.title ?? 'Sousou no Frieren'}
        malId={malId}
        coverUrl={sampleAnime?.coverUrl ?? null}
        episodes={previewEpisodes}
        activeEpisode={previewEpisodes[0]}
        onSelectEpisode={() => {}}
        driveAccessToken={null}
        profileId={profileId}
        episodesWatched={sampleAnime?.episodesWatched ?? 0}
        totalEpisodes={sampleAnime?.totalEpisodes ?? 28}
        onMarkEpisodeWatched={() => {}}
      />
    </Suspense>
  );
}
