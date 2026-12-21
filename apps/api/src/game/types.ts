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
  /** when the room last started waiting for a round (created or «یک دست دیگر»): closes if not started in time */
  waitingSince?: number;
  /** players whose app is closed (no connection), since when; cleared when they come back */
  awaySince?: Record<string, number>;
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

/** timing override for tests only (e.g. ROOM_WAIT_START_MS=4000); production uses the defaults */
function envMs(name: string, def: number) {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : def;
}

export const COUNTDOWN_MS = 3500;
export const FEEDBACK_MS = 900;
export const GRACE_MS = 1500;
export const MAX_PLAYERS = 5;
export const REVEAL_MS = 2600;
/** a waiting room that is not started within this time is closed and its players released */
export const WAIT_START_MS = envMs('ROOM_WAIT_START_MS', 5 * 60_000);
/** a finished room nobody brings back to a new round is closed after this time */
export const FINISHED_IDLE_MS = envMs('ROOM_FINISHED_IDLE_MS', 10 * 60_000);
/** a player whose app stays closed this long during a round no longer holds up the results */
export const AWAY_IN_GAME_MS = envMs('ROOM_AWAY_IN_GAME_MS', 20_000);
/** …and this long in the waiting room or between rounds: released (the host's room closes) */
export const AWAY_IN_LOBBY_MS = envMs('ROOM_AWAY_IN_LOBBY_MS', 60_000);
