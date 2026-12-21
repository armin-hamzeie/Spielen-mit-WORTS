import {
  bigint,
  customType,
  bigserial,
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

export const QUESTION_TYPES = ['VOCAB', 'GRAMMAR', 'ARTICLE', 'DE_FA', 'FA_DE', 'PICTURE'] as const;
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
    /** 6-digit code others type to add this user as a friend */
    friendCode: text('friend_code'),
    /** Content editor: may add questions and words in the admin panel (granted by the main admin). */
    isEditor: boolean('is_editor').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('users_phone_idx').on(t.phone), uniqueIndex('users_friend_code_idx').on(t.friendCode)],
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
    /** PICTURE questions: "/api/qimg/<32 hex>" (admin upload) shown above the prompt */
    image: text('image'),
    tags: jsonb('tags').$type<string[]>().notNull().default([]),
    active: boolean('active').notNull().default(true),
    /** Who added it (null for built-in content) */
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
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
    /** Who added it (null for built-in content) */
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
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
  /** PICTURE questions: image URL shown above the prompt */
  image?: string | null;
}

export const GAME_MODES = ['CLASSIC', 'ARTICLE_BLITZ', 'SPEED_RACE', 'MIX'] as const;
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

// ───────────────────────── social: friends, chats, push ─────────────────────────

/** Friendship is mutual: adding by code writes both directions. */
export const friendships = pgTable(
  'friendships',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    friendId: uuid('friend_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.friendId] }), index('friendships_friend_idx').on(t.friendId)],
);

export const conversationKindEnum = pgEnum('conversation_kind', ['ROOM', 'DIRECT']);

/** A chat: one per multiplayer room (kept after the room closes) or one per pair of friends. */
export const conversations = pgTable(
  'conversations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: conversationKindEnum('kind').notNull(),
    roomId: uuid('room_id').references(() => rooms.id, { onDelete: 'set null' }),
    /** "<smaller user id>:<larger user id>" for direct chats */
    directKey: text('direct_key'),
    title: text('title'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastMessageAt: timestamp('last_message_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('conversations_room_idx').on(t.roomId),
    uniqueIndex('conversations_direct_idx').on(t.directKey),
    index('conversations_last_idx').on(t.lastMessageAt),
  ],
);

export const conversationMembers = pgTable(
  'conversation_members',
  {
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** id of the last message this member has seen */
    lastReadId: bigint('last_read_id', { mode: 'number' }).notNull().default(0),
    /** «حذف گفتگو» for this member only: messages up to this id are hidden from them */
    clearedId: bigint('cleared_id', { mode: 'number' }).notNull().default(0),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.conversationId, t.userId] }), index('conversation_members_user_idx').on(t.userId)],
);

export const messages = pgTable(
  'messages',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    senderId: uuid('sender_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    /** client-generated id so a resend after a network blip is not stored twice */
    clientId: text('client_id'),
    deleted: boolean('deleted').notNull().default(false),
    /** sent by the admin from the chats page (shown as «مدیر Frage») */
    asAdmin: boolean('as_admin').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('messages_conv_idx').on(t.conversationId, t.id), uniqueIndex('messages_client_idx').on(t.senderId, t.clientId)],
);

/** Web Push subscriptions (one per installed browser/device). */
export const pushSubscriptions = pgTable(
  'push_subscriptions',
  {
    endpoint: text('endpoint').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('push_subscriptions_user_idx').on(t.userId)],
);

export type Conversation = typeof conversations.$inferSelect;
export type Message = typeof messages.$inferSelect;

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });

/** Profile pictures users upload from their phone (already resized to a small square on the phone). */
export const avatarImages = pgTable(
  'avatar_images',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    mime: text('mime').notNull(),
    data: bytea('data').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('avatar_images_user_idx').on(t.userId)],
);

/** Images of admin-made PICTURE questions (served at /api/qimg/<32 hex>). */
export const questionImages = pgTable('question_images', {
  id: uuid('id').primaryKey().defaultRandom(),
  mime: text('mime').notNull(),
  data: bytea('data').notNull(),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Dialogs shown once to every user who had an account when it was published:
 * release notes (kind RELEASE, added by a migration) and admin announcements.
 */
export const announcements = pgTable('announcements', {
  id: serial('id').primaryKey(),
  kind: text('kind').notNull().default('ADMIN'),
  title: text('title').notNull(),
  body: text('body').notNull(),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const announcementReads = pgTable(
  'announcement_reads',
  {
    announcementId: integer('announcement_id')
      .notNull()
      .references(() => announcements.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    readAt: timestamp('read_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.announcementId, t.userId] })],
);

/** Friend requests sent from a game room (tap a player's avatar); accepting makes a mutual friendship. */
export const friendRequests = pgTable(
  'friend_requests',
  {
    fromId: uuid('from_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    toId: uuid('to_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.fromId, t.toId] }), index('friend_requests_to_idx').on(t.toId)],
);
