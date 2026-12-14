import Anthropic from '@anthropic-ai/sdk';
import { Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import type Redis from 'ioredis';
import { REDIS } from '../common/redis';
import { config } from '../config';
import type { Review } from './review.service';

const SYSTEM = `تو یک معلم صبور و دقیق زبان آلمانی برای فارسی‌زبان‌ها هستی.
به هر اشتباه بازیکن به فارسی و کوتاه جواب بده: چرا جواب درست، درست است، چرا انتخاب او غلط بود، و یک نکته یا مثال کوتاه آلمانی برای به خاطر سپردن.
در پایان یک جمله‌ی انگیزشی کوتاه بنویس. از Markdown ساده (تیتر ### و لیست) استفاده کن. کلمات آلمانی را دقیق و با آرتیکل درست بنویس.`;

/** Optional AI explanations for the smart review. Enabled only when ANTHROPIC_API_KEY is set. */
@Injectable()
export class AiReviewService {
  private readonly log = new Logger('AiReview');
  private readonly client = config.anthropicKey ? new Anthropic({ apiKey: config.anthropicKey }) : null;

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  get available() {
    return !!this.client;
  }

  async explain(roomId: string, userId: string, level: string, review: Review): Promise<string> {
    if (!this.client) throw new ServiceUnavailableException({ message: 'توضیح هوشمند فعال نیست' });
    const cacheKey = `ai:${roomId}:${userId}`;
    const cached = await this.redis.get(cacheKey);
    if (cached) return cached;

    const items = [...review.wrong, ...review.slow.filter((s) => s.correct)].slice(0, 12);
    if (!items.length) return 'همه را درست و با سرعت خوب جواب دادی؛ چیزی برای توضیح نمانده! 🎉';

    const lines = items.map((i) => {
      const chosen = i.chosenIndex === null ? '(بی‌پاسخ)' : i.options[i.chosenIndex];
      return `- [${i.typeLabel}] سوال: «${i.prompt}» | گزینه‌ها: ${i.options.join(' / ')} | انتخاب بازیکن: ${chosen} | جواب درست: ${i.options[i.correctIndex]}${i.correct ? ' (درست بود ولی خیلی مکث کرد)' : ''}`;
    });
    const prompt = `سطح بازیکن: ${level}\nاشتباه‌ها و مکث‌های طولانی این بازی:\n${lines.join('\n')}`;

    try {
      const res = await this.client.beta.messages.create({
        model: 'claude-opus-5-5',
        max_tokens: 4000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'low' },
        system: SYSTEM,
        messages: [{ role: 'user', content: prompt }],
      } as Anthropic.Beta.MessageCreateParamsNonStreaming);
      if (res.stop_reason === 'refusal') throw new Error('refusal');
      const text = res.content
        .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
        .map((b) => b.text)
        .join('\n')
        .trim();
      await this.redis.set(cacheKey, text, 'EX', 30 * 86400);
      return text;
    } catch (e) {
      if (e instanceof Anthropic.RateLimitError) this.log.warn('Claude rate limited');
      else if (e instanceof Anthropic.APIError) this.log.error(`Claude API error ${e.status}: ${e.message}`);
      else this.log.error(`AI review failed: ${(e as Error).message}`);
      throw new ServiceUnavailableException({ message: 'توضیح هوشمند در دسترس نیست، کمی بعد دوباره امتحان کنید' });
    }
  }
}
