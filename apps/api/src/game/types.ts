import type { AnswerRecord, Level, QuestionType, RoomSettings } from '../db/schema';

export interface LivePlayer {
  id: string;
  displayName: string;
  avatar: string;
  joinedAt: number;
  /** left during a game: no longer waited for, still ranked */
  left?: boolean;
}

export type LiveStatus = 'WAITING' | 'COUNTDOWN' | 'PLAYING' | 'FINISHED' | 'CLOSED';

export interface LiveRoom {
  id: string;
  name: string;
  level: Level;
  isPrivate: boolean;
  code: string | null;
  hostId: string;
  status: LiveStatus;
  settings: RoomSettings;
  players: LivePlayer[];
  createdAt: number;
  lastActivity: number;
  startAt?: number;
  endsAt?: number;
  results?: PlayerResult[];
  /** SPEED_RACE: shared question pointer */
  currentIdx?: number;
  qStartAt?: number;
  qEndsAt?: number;
  /** id of the persisted rooms row's kind */
  kind: 'MULTI' | 'PRACTICE' | 'DAILY';
  /**
   * rooms row of the current (or last) round. A multiplayer room lives on between rounds
   * under the same id (url, chat, code); every round gets its own row for history.
   */
  gameId?: string;
  /** the host left during a round: the room closes once the results are out */
  hostLeft?: boolean;
}

export interface Progress {
  idx: number;
  shownAt: number;
  answers: AnswerRecord[];
  finishedAt?: number;
}

export interface PublicQuestion {
  index: number;
  total: number;
  type: QuestionType;
  prompt: string;
  options: string[];
  image?: string | null;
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

export const COUNTDOWN_MS = 3500;
export const FEEDBACK_MS = 900;
export const GRACE_MS = 1500;
export const MAX_PLAYERS = 5;
export const REVEAL_MS = 2600;
