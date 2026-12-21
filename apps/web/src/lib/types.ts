export const LEVELS = ['A1', 'A2', 'B1', 'B2'] as const;
export type Level = (typeof LEVELS)[number];
export const QUESTION_TYPES = ['VOCAB', 'GRAMMAR', 'ARTICLE', 'DE_FA', 'FA_DE', 'PICTURE'] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];
export const GAME_MODES = ['CLASSIC', 'MIX', 'ARTICLE_BLITZ', 'SPEED_RACE'] as const;
export type GameMode = (typeof GAME_MODES)[number];
/** speed race: seconds per question */
export const PER_QUESTION_MIN = 3;
export const PER_QUESTION_MAX = 120;

export const TYPE_LABEL: Record<QuestionType, string> = {
  VOCAB: 'لغت',
  GRAMMAR: 'گرامر',
  ARTICLE: 'آرتیکل',
  DE_FA: 'آلمانی ← فارسی',
  FA_DE: 'فارسی ← آلمانی',
  PICTURE: 'تصویری',
};

export const MODE_INFO: Record<GameMode, { label: string; desc: string; icon: string }> = {
  CLASSIC: { label: 'کلاسیک', desc: 'هر کس با سرعت خودش؛ نتیجه برای همه همزمان', icon: '🎯' },
  MIX: { label: 'ترکیبی', desc: 'همه نوع سؤال، کاملاً تصادفی؛ هر سؤال یک سورپرایز', icon: '🎲' },
  ARTICLE_BLITZ: { label: 'بلیتس آرتیکل', desc: 'فقط der / die / das، سریع و پرهیجان', icon: '⚡' },
  SPEED_RACE: { label: 'مسابقه سرعت', desc: 'همه یک سؤال را همزمان می‌بینند؛ فقط اولین جواب درست امتیاز می‌گیرد', icon: '🏁' },
};

export interface Me {
  id: string;
  phone: string;
  friendCode: string | null;
  displayName: string | null;
  avatar: string;
  xp: number;
  gamesPlayed: number;
  isAdmin: boolean;
  /** content editor (not the main admin): may add questions and words */
  isEditor: boolean;
  /** main admin or content editor */
  canEditContent: boolean;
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
  status: 'WAITING' | 'PLAYING' | 'FINISHED';
  mode: GameMode;
  types: QuestionType[];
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
  /** id of the current (or last) round, for its history/review */
  gameId: string;
  settings: RoomSettings;
  startAt: number | null;
  endsAt: number | null;
  /** waiting room only: when it closes if the game has not started */
  closesAt?: number | null;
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
  image?: string | null;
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
  /** speed race: somebody else answered correctly first */
  taken?: boolean;
  firstCorrectUserId?: string;
}

export interface ReviewItem {
  order: number;
  key: string;
  type: QuestionType;
  typeLabel: string;
  prompt: string;
  image?: string | null;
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

// ───────────── social ─────────────

export interface Friend {
  id: string;
  displayName: string;
  avatar: string;
  xp: number;
  online: boolean;
  inGame: boolean;
  lastSeenAt: string;
}

export interface ChatMessage {
  id: number;
  conversationId: string;
  senderId: string;
  body: string;
  deleted: boolean;
  /** written by the admin from the admin chats page */
  asAdmin?: boolean;
  clientId: string | null;
  createdAt: string;
  /** client-only: still sending / failed to send */
  pending?: boolean;
  failed?: boolean;
}

export interface ChatMember {
  id: string;
  displayName: string;
  avatar: string;
  lastReadId: number;
  online: boolean;
}

export interface ChatDetail {
  id: string;
  kind: 'ROOM' | 'DIRECT';
  roomId: string | null;
  title: string | null;
  isMember: boolean;
  canSend: boolean;
  members: ChatMember[];
  messages: ChatMessage[];
  hasMore: boolean;
}

export interface ChatListItem {
  id: string;
  kind: 'ROOM' | 'DIRECT';
  roomId: string | null;
  title: string | null;
  unread: number;
  updatedAt: string;
  members: { id: string; displayName: string; avatar: string; online: boolean }[];
  lastMessage: { id: number; senderId: string; body: string; deleted: boolean; createdAt: string } | null;
}

export interface ChatEvent {
  conversationId: string;
  kind: 'ROOM' | 'DIRECT';
  title: string | null;
  roomId: string | null;
  message: ChatMessage;
}

export interface RoomInvite {
  roomId: string;
  roomName: string;
  level: Level;
  mode: GameMode;
  isPrivate: boolean;
  from: { id: string; displayName: string; avatar: string };
  at: number;
}
