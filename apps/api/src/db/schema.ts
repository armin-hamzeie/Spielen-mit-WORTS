import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const LEVELS = ['A1', 'A2', 'B1', 'B2'] as const;
export type Level = (typeof LEVELS)[number];

export const QUESTION_TYPES = ['VOCAB', 'GRAMMAR', 'ARTICLE', 'DE_FA', 'FA_DE'] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export const ARTICLES = ['der', 'die', 'das'] as const;

export const levelEnum = pgEnum('level', LEVELS);
export const questionTypeEnum = pgEnum('question_type', QUESTION_TYPES);
export const userStatusEnum = pgEnum('user_status', ['ACTIVE', 'SUSPENDED', 'BANNED']);
export const roomKindEnum = pgEnum('room_kind', ['MULTI', 'PRACTICE', 'DAILY']);
export const roomStatusEnum = pgEnum('room_status', ['WAITING', 'PLAYING', 'FINISHED', 'CLOSED']);

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Normalised Iranian mobile number, e.g. 09121234567 */
    phone: text('phone').notNull(),
    displayName: text('display_name'),
    avatar: text('avatar').notNull().default(''),
    status: userStatusEnum('status').notNull().default('ACTIVE'),
    suspendedUntil: timestamp('suspended_until', { withTimezone: true }),
    statusReason: text('status_reason'),
    xp: integer('xp').notNull().default(0),
    gamesPlayed: integer('games_played').notNull().default(0),
    preferredLevel: levelEnum('preferred_level').notNull().default('A1'),
    streak: integer('streak').notNull().default(0),
    bestStreak: integer('best_streak').notNull().default(0),
    /** YYYY-MM-DD (Europe/Berlin) of the last finished daily challenge */
    lastDailyDate: text('last_daily_date'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('users_phone_idx').on(t.phone)],
);

/** Hand-written questions (grammar, custom vocab...). */
export const questions = pgTable(
  'questions',
  {
    id: serial('id').primaryKey(),
    type: questionTypeEnum('type').notNull(),
    level: levelEnum('level').notNull(),
    prompt: text('prompt').notNull(),
    options: jsonb('options').$type<string[]>().notNull(),
    correctIndex: integer('correct_index').notNull(),
    explanation: text('explanation'),
    tags: jsonb('tags').$type<string[]>().notNull().default([]),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('questions_level_type_idx').on(t.level, t.type)],
);

/** Word bank: ARTICLE / DE_FA / FA_DE questions are generated from these. */
export const words = pgTable(
  'words',
  {
    id: serial('id').primaryKey(),
    level: levelEnum('level').notNull(),
    german: text('german').notNull(),
    /** der/die/das for nouns, null for other word classes */
    article: text('article'),
    plural: text('plural'),
    persian: text('persian').notNull(),
    example: text('example'),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('words_level_idx').on(t.level), uniqueIndex('words_german_level_idx').on(t.german, t.level)],
);

export interface QuestionSnapshot {
  key: string;
  type: QuestionType;
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation?: string | null;
  /** German noun for article questions (used by the smart review) */
  noun?: string;
}

export const GAME_MODES = ['CLASSIC', 'ARTICLE_BLITZ', 'SPEED_RACE'] as const;
export type GameMode = (typeof GAME_MODES)[number];

export interface RoomSettings {
  questionCount: number;
  durationSec: number;
  types: QuestionType[];
  maxPlayers: number;
  mode: GameMode;
  /** SPEED_RACE only: seconds per question */
  perQuestionSec?: number;
}

export const rooms = pgTable(
  'rooms',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    level: levelEnum('level').notNull(),
    isPrivate: boolean('is_private').notNull().default(false),
    code: text('code'),
    hostId: uuid('host_id')
      .notNull()
      .references(() => users.id),
    status: roomStatusEnum('status').notNull().default('WAITING'),
    kind: roomKindEnum('kind').notNull().default('MULTI'),
    /** YYYY-MM-DD for daily challenges */
    dailyDate: text('daily_date'),
    settings: jsonb('settings').$type<RoomSettings>().notNull(),
    questions: jsonb('questions').$type<QuestionSnapshot[]>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    endedAt: timestamp('ended_at', { withTimezone: true }),
  },
  (t) => [index('rooms_status_idx').on(t.status), index('rooms_daily_idx').on(t.dailyDate, t.level)],
);

export interface AnswerRecord {
  key: string;
  chosenIndex: number | null;
  correct: boolean;
  timeMs: number;
  points?: number;
}

export const roomPlayers = pgTable(
  'room_players',
  {
    roomId: uuid('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    rank: integer('rank'),
    correct: integer('correct').notNull().default(0),
    total: integer('total').notNull().default(0),
    timeMs: integer('time_ms').notNull().default(0),
    points: integer('points').notNull().default(0),
    xpGained: integer('xp_gained').notNull().default(0),
    kicked: boolean('kicked').notNull().default(false),
    answers: jsonb('answers').$type<AnswerRecord[]>().notNull().default([]),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.roomId, t.userId] }), index('room_players_user_idx').on(t.userId)],
);

/** Personal mistakes notebook: wrong answers come back in practice until mastered. */
export const mistakes = pgTable(
  'mistakes',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    question: jsonb('question').$type<QuestionSnapshot>().notNull(),
    wrongCount: integer('wrong_count').notNull().default(1),
    correctStreak: integer('correct_streak').notNull().default(0),
    mastered: boolean('mastered').notNull().default(false),
    lastWrongAt: timestamp('last_wrong_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.key] })],
);

export type User = typeof users.$inferSelect;
export type Room = typeof rooms.$inferSelect;
export type Question = typeof questions.$inferSelect;
export type Word = typeof words.$inferSelect;

/** Small key/value store for app bookkeeping, e.g. which built-in content version has been applied. */
export const appMeta = pgTable('app_meta', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});
