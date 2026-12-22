export interface DbUser {
  id: number;
  uid: string;
  email: string;
  displayName: string | null;
  createdAt: Date;
}

export interface DbGame {
  id: number;
  userId: number;
  profileId: string;
  title: string;
  developer: string;
  platform: string;
  genre: string;
  releaseYear: number;
  status: string;
  rating: number | null;
  hoursPlayed: number;
  isFavorite: boolean;
  coverUrl: string | null;
  accentTone: string;
  summary: string;
  notes: string;
  sessionsJson: string;
  goalsJson: string;
  achievementsJson: string;
  mediaType: string;
  episodesWatched: number;
  totalEpisodes: number | null;
  externalId: string | null;
  createdAt: Date;
  updatedAt: Date;
}
