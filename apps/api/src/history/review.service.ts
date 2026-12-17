import { Injectable } from '@nestjs/common';
import type { AnswerRecord, QuestionSnapshot, QuestionType } from '../db/schema';

export const TYPE_LABEL: Record<QuestionType, string> = {
  VOCAB: 'لغت',
  GRAMMAR: 'گرامر',
  ARTICLE: 'آرتیکل',
  DE_FA: 'معنا (آلمانی ← فارسی)',
  FA_DE: 'معنا (فارسی ← آلمانی)',
  PICTURE: 'تصویری',
};

/** Well-known noun endings that predict the article (with the usual exceptions noted). */
const ARTICLE_RULES: { re: RegExp; article: string; label: string }[] = [
  { re: /(ung|heit|keit|schaft|ion|tät|ik|ur|enz|anz|ei|ie)$/i, article: 'die', label: 'اسم‌های ختم به ‎-ung، ‎-heit، ‎-keit، ‎-schaft، ‎-ion، ‎-tät، ‎-ei معمولاً die هستند' },
  { re: /(chen|lein|ment|um|ma|tum)$/i, article: 'das', label: 'اسم‌های ختم به ‎-chen، ‎-lein، ‎-ment، ‎-um معمولاً das هستند' },
  { re: /(ling|ismus|or|ig|ich|ant|ent|ist|er)$/i, article: 'der', label: 'اسم‌های ختم به ‎-ling، ‎-ismus، ‎-or، ‎-ig، ‎-ist معمولاً der هستند' },
  { re: /^ge.+e$/i, article: 'das', label: 'اسم‌های جمعی که با Ge- شروع و به ‎-e ختم می‌شوند اغلب das هستند' },
];

export interface ReviewItem {
  order: number;
  key: string;
  type: QuestionType;
  typeLabel: string;
  prompt: string;
  image: string | null;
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

@Injectable()
export class ReviewService {
  build(qs: QuestionSnapshot[], answers: AnswerRecord[], roomAvgPercent: number | null = null): Review {
    const byKey = new Map(answers.map((a) => [a.key, a]));
    const answeredTimes = answers.filter((a) => a.chosenIndex !== null).map((a) => a.timeMs).sort((a, b) => a - b);
    const median = answeredTimes.length ? answeredTimes[Math.floor(answeredTimes.length / 2)] : 0;
    const slowLimit = Math.max(median * 2, 10_000);

    const items: ReviewItem[] = qs.map((q, i) => {
      const a = byKey.get(q.key);
      const chosen = a?.chosenIndex ?? null;
      const timeMs = a?.timeMs ?? 0;
      let hint: string | null = null;
      if ((q.type === 'ARTICLE' || q.type === 'PICTURE') && q.noun) {
        const rule = ARTICLE_RULES.find((r) => r.re.test(q.noun!));
        if (rule && rule.article === q.options[q.correctIndex]) hint = rule.label;
      }
      return {
        order: i + 1,
        key: q.key,
        type: q.type,
        typeLabel: TYPE_LABEL[q.type],
        prompt: q.prompt,
        image: q.image ?? null,
        options: q.options,
        chosenIndex: chosen,
        correctIndex: q.correctIndex,
        correct: !!a?.correct,
        timeMs,
        slow: chosen !== null && answeredTimes.length >= 3 && timeMs > slowLimit,
        explanation: q.explanation ?? null,
        hint,
      };
    });

    const types = [...new Set(qs.map((q) => q.type))];
    const byType = types
      .map((t) => {
        const of = items.filter((i) => i.type === t);
        const correct = of.filter((i) => i.correct).length;
        return { type: t, label: TYPE_LABEL[t], correct, total: of.length, percent: Math.round((correct / of.length) * 100) };
      })
      .sort((a, b) => a.percent - b.percent);

    const wrong = items.filter((i) => !i.correct);
    const slow = items.filter((i) => i.slow);
    const total = items.length;
    const correct = total - wrong.length;
    const percent = total ? Math.round((correct / total) * 100) : 0;
    const unanswered = items.filter((i) => i.chosenIndex === null).length;

    const insights: string[] = [];
    if (percent === 100) insights.push('عالی! همه سوال‌ها را درست جواب دادی. وقتش است سطح بالاتر را امتحان کنی.');
    else if (percent >= 80) insights.push(`خیلی خوب بود: ${correct} از ${total}. فقط چند نکته کوچک مانده.`);
    else if (percent >= 50) insights.push(`${correct} از ${total} درست. پایه خوبی داری، روی نقاط ضعف زیر تمرکز کن.`);
    else insights.push(`${correct} از ${total} درست. پیشنهاد می‌کنم اشتباه‌ها را در «تمرین اشتباه‌ها» مرور کنی.`);

    const weakest = byType.find((t) => t.total >= 2 && t.percent < 60);
    if (weakest && byType.length > 1) insights.push(`نقطه ضعف اصلی: ${weakest.label} (${weakest.percent}٪ درست).`);
    const strongest = [...byType].reverse().find((t) => t.total >= 2 && t.percent >= 80);
    if (strongest && strongest !== weakest && byType.length > 1) insights.push(`نقطه قوت: ${strongest.label} (${strongest.percent}٪).`);

    const articleWrong = wrong.filter((w) => w.type === 'ARTICLE');
    if (articleWrong.length >= 2) {
      const counts: Record<string, number> = {};
      for (const w of articleWrong) {
        const chosen = w.chosenIndex !== null ? w.options[w.chosenIndex] : null;
        if (chosen) counts[chosen] = (counts[chosen] ?? 0) + 1;
      }
      const [fav, n] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0] ?? [];
      if (fav && n >= 2) insights.push(`در آرتیکل‌ها ${n} بار «${fav}» را اشتباه انتخاب کردی؛ وقتی مطمئن نیستی به پسوند اسم دقت کن.`);
    }
    if (slow.length) insights.push(`روی ${slow.length} سوال بیش از حد معمول مکث کردی؛ یعنی هنوز کاملاً مسلط نیستی (پایین علامت خورده‌اند).`);
    if (unanswered) insights.push(`${unanswered} سوال بی‌پاسخ ماند. سعی کن زمان را بهتر مدیریت کنی.`);
    if (roomAvgPercent !== null && total) {
      const diff = percent - roomAvgPercent;
      if (diff >= 10) insights.push(`${diff}٪ بهتر از میانگین اتاق بودی.`);
      else if (diff <= -10) insights.push(`${-diff}٪ پایین‌تر از میانگین اتاق؛ دفعه بعد جبران می‌کنی!`);
    }

    return {
      items,
      wrong,
      slow,
      byType,
      avgTimeMs: answeredTimes.length ? Math.round(answeredTimes.reduce((s, t) => s + t, 0) / answeredTimes.length) : 0,
      roomAvgPercent,
      insights,
    };
  }
}
