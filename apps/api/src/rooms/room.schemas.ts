import { z } from 'zod';
import { GAME_MODES, LEVELS, QUESTION_TYPES } from '../db/schema';

/** Speed race: seconds per question the creator may pick. */
export const PER_QUESTION_MIN = 3;
export const PER_QUESTION_MAX = 120;

export const roomCreateSchema = z.object({
  name: z.string().trim().min(2).max(40),
  level: z.enum(LEVELS),
  isPrivate: z.boolean(),
  mode: z.enum(GAME_MODES).default('CLASSIC'),
  types: z.array(z.enum(QUESTION_TYPES)).min(1).max(QUESTION_TYPES.length).default([...QUESTION_TYPES]),
  questionCount: z.number().int().min(5).max(30),
  durationSec: z.number().int().min(60).max(900),
  perQuestionSec: z.number().int().min(PER_QUESTION_MIN).max(PER_QUESTION_MAX).default(15),
  maxPlayers: z.number().int().min(2).max(5).default(5),
});

export const roomPatchSchema = z.object({
  name: z.string().trim().min(2).max(40).optional(),
  level: z.enum(LEVELS).optional(),
  isPrivate: z.boolean().optional(),
  settings: z
    .object({
      mode: z.enum(GAME_MODES).optional(),
      types: z.array(z.enum(QUESTION_TYPES)).min(1).optional(),
      questionCount: z.number().int().min(5).max(30).optional(),
      durationSec: z.number().int().min(60).max(900).optional(),
      perQuestionSec: z.number().int().min(PER_QUESTION_MIN).max(PER_QUESTION_MAX).optional(),
      maxPlayers: z.number().int().min(2).max(5).optional(),
    })
    .optional(),
});
