export const LEVELS = ['A1', 'A2', 'B1', 'B2'] as const;
export type Level = (typeof LEVELS)[number];
export type QuestionType = 'VOCAB' | 'GRAMMAR' | 'ARTICLE' | 'DE_FA' | 'FA_DE';
export type GameMode = 'CLASSIC' | 'ARTICLE_BLITZ' | 'SPEED_RACE';

export const TYPE_LABEL: Record<QuestionType, string> = {
  VOCAB: 'لغت',
  GRAMMAR: 'گرامر',
  ARTICLE: 'آرتیکل',
  DE_FA: 'آلمانی ← فارسی',
  FA_DE: 'فارسی ← آلمانی',
};

export const MODE_INFO: Record<GameMode, { label: string; desc: string; icon: string }> = {
  CLASSIC: { label: 'کلاسیک', desc: 'هر کس با سرعت خودش؛ نتیجه برای همه همزمان', icon: '🎯' },
  ARTICLE_BLITZ: { label: 'بلیتس آرتیکل', desc: 'فقط der / die / das، سریع و پرهیجان', icon: '⚡' },
  SPEED_RACE: { label: 'مسابقه سرعت', desc: 'همه یک سوال را همزمان می‌بینند؛ اولین جواب درست امتیاز بیشتری دارد', icon: '🏁' },
};

export interface Me {
  id: string;
  phone: string;
  displayName: string | null;
  avatar: string;
  xp: number;
  gamesPlayed: number;
  isAdmin: boolean;
  needsOnboarding: boolean;
  preferredLevel: Level;
}

export interface RoomSettings {
  questionCount: number;
  durationSec: number;
  types: QuestionType[];
  maxPlayers: number;
  mode: GameMode;
  perQuestionSec?: number;
}

export interface LobbyRoom {
  id: string;
  name: string;
  level: Level;
  isPrivate: boolean;
  status: 'WAITING' | 'PLAYING';
  mode: GameMode;
  questionCount: number;
  durationSec: number;
  maxPlayers: number;
  players: { id: string; displayName: string; avatar: string }[];
  hostId: string;
  createdAt: number;
}

export interface RoomPlayer {
  id: string;
  displayName: string;
  avatar: string;
  connected: boolean;
  left: boolean;
  answered: number;
  finished: boolean;
}

export interface PlayerResult {
  user: { id: string; displayName: string; avatar: string };
  correct: number;
  total: number;
  percent: number;
  timeMs: number;
  points: number;
  rank: number;
  xpGained: number;
  left?: boolean;
}

export interface RoomState {
  id: string;
  name: string;
  level: Level;
  isPrivate: boolean;
  code: string | null;
  hostId: string;
  status: 'WAITING' | 'COUNTDOWN' | 'PLAYING' | 'FINISHED' | 'CLOSED';
  kind: 'MULTI' | 'PRACTICE' | 'DAILY';
  settings: RoomSettings;
  startAt: number | null;
  endsAt: number | null;
  currentIdx: number | null;
  qStartAt: number | null;
  qEndsAt: number | null;
  serverNow: number;
  results: PlayerResult[] | null;
  players: RoomPlayer[];
}

export interface PublicQuestion {
  index: number;
  total: number;
  type: QuestionType;
  prompt: string;
  options: string[];
}

export interface AnswerFeedback {
  correct: boolean;
  correctIndex: number;
  explanation: string | null;
  next: PublicQuestion | null;
  finished: boolean;
  score?: number;
  points?: number;
  first?: boolean;
  stale?: boolean;
}

export interface ReviewItem {
  order: number;
  key: string;
  type: QuestionType;
  typeLabel: string;
  prompt: string;
  options: string[];
  chosenIndex: number | null;
  correctIndex: number;
  correct: boolean;
  timeMs: number;
  slow: boolean;
  explanation: string | null;
  hint: string | null;
}

export interface Review {
  items: ReviewItem[];
  wrong: ReviewItem[];
  slow: ReviewItem[];
  byType: { type: QuestionType; label: string; correct: number; total: number; percent: number }[];
  avgTimeMs: number;
  roomAvgPercent: number | null;
  insights: string[];
}
