// ============================================
// AniVerse — Shared TypeScript Types
// ============================================

export interface Anime {
  mal_id: number;
  title: string;
  title_english: string | null;
  title_japanese: string | null;
  titles?: { type: string; title: string }[];
  title_synonyms?: string[];
  synopsis: string | null;
  type: string | null;
  episodes: number | null;
  status: string | null;
  score: number | null;
  scored_by: number | null;
  rank: number | null;
  popularity: number | null;
  members: number | null;
  rating: string | null;
  season: string | null;
  year: number | null;
  studios: Studio[];
  genres: Genre[];
  images: {
    jpg: {
      image_url: string;
      small_image_url: string;
      large_image_url: string;
    };
    webp: {
      image_url: string;
      small_image_url: string;
      large_image_url: string;
    };
  };
  banner_image?: string | null;
  trailer: {
    youtube_id: string | null;
    url: string | null;
  } | null;
  duration: string | null;
  source: string | null;
  aired: {
    from: string | null;
    to: string | null;
    string: string | null;
  } | null;
  broadcast?: {
    day?: string | null;
    time?: string | null;
    timezone?: string | null;
    string?: string | null;
  } | null;
  airing_at?: number | null;
  episode?: number | null;
  relations?: any[];
}

export interface Genre {
  mal_id: number;
  name: string;
  type: string;
}

export interface Studio {
  mal_id: number;
  name: string;
  type: string;
}

export interface AnimeSeason {
  mal_id: number;
  title: string;
  title_english: string | null;
  title_japanese: string | null;
  image: string | null;
  year: number | null;
  format: string | null;
  episodes: number | null;
  status: string | null;
  season_label: string;
  season_number: number | null;
  is_current: boolean;
}

export interface Episode {
  mal_id: number;
  title: string | null;
  title_japanese: string | null;
  title_romanji: string | null;
  aired: string | null;
  filler: boolean;
  recap: boolean;
  episode_number: number;
}

export interface StreamSource {
  url: string;
  type: "hls" | "mp4";
  quality?: string;
  headers?: Record<string, string>;
}

export interface SubtitleTrack {
  id?: string;
  url: string;
  label: string;
  lang: string;
  type?: "vtt" | "srt" | "ssa" | "ass" | "json";
}

export interface SkipInterval {
  type: "op" | "ed" | "recap" | string;
  start: number;
  end: number;
  episodeLength: number;
  source?: "stream" | "aniskip" | "subtitles";
}

export interface StreamQualityOption {
  label: string;
  url: string;
}

export interface StreamServer {
  id: string;
  name: string;
  category: string;   // "SUB" | "DUB" | "RAW"
  url: string;
  type: "hls" | "mp4";
  quality?: string;
  qualities?: StreamQualityOption[];
  headers?: Record<string, string>;
  subtitles?: SubtitleTrack[];
  thumbnails?: string;
  skips?: SkipInterval[];
}

export interface MultiStreamResult {
  servers: StreamServer[];
  default: number;
  message?: string;    // error message when servers is empty
}

export interface WatchHistoryEntry {
  id: string;
  user_id: string;
  anime_id: number;
  anime_title: string;
  anime_image: string | null;
  episode_number: number;
  episode_title: string | null;
  progress_seconds: number;
  duration_seconds: number;
  watched_at: string;
}

export interface WatchlistEntry {
  id: string;
  user_id: string;
  anime_id: number;
  anime_title: string;
  anime_image: string | null;
  anime_type: string | null;
  added_at: string;
}

export interface ApiResponse<T> {
  data: T;
  pagination?: {
    last_visible_page: number;
    has_next_page: boolean;
    current_page: number;
    items: {
      count: number;
      total: number;
      per_page: number;
    };
  };
}

export interface UserProfile {
  id: string;
  username: string | null;
  avatar_url: string | null;
  created_at: string;
}

export interface VideoReport {
  id: string;
  anime_id: number;
  anime_title: string;
  anime_image: string | null;
  episode_number: number;
  server_name: string;
  category: string;
  reason: string;
  details: string;
  reporter_email: string;
  status: "open" | "resolved";
  report_count: number;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
}

export type CommentReportCategory =
  | "spoiler"
  | "bad_language"
  | "sexual"
  | "harassment"
  | "spam"
  | "other";

export type CommentReportAction =
  | "marked_spoiler"
  | "deleted_comment"
  | "dismissed";

export interface CommentReport {
  id: string;
  anime_id: number;
  anime_title: string;
  anime_image: string | null;
  episode_number: number;
  comment_id: string;
  comment_author: string;
  comment_content: string;
  comment_is_spoiler: boolean;
  category: CommentReportCategory;
  reason: string;
  details: string;
  reporter_email: string;
  status: "open" | "resolved";
  action_taken: CommentReportAction | null;
  report_count: number;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
}

export type ReactionType = "like" | "love" | "fire" | "funny" | "sad";

export interface EpisodeComment {
  id: string;
  parent_id: string | null;
  author_name: string;
  author_avatar: string | null;
  is_guest: boolean;
  content: string;
  is_spoiler: boolean;
  likes_count: number;
  liked_by_me: boolean;
  can_delete: boolean;
  created_at: string;
}

export interface EpisodeDiscussion {
  reactions: Record<ReactionType, number>;
  userReactions: ReactionType[];
  comments: EpisodeComment[];
}
