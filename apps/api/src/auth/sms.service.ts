import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { config } from '../config';

/**
 * Sends login codes through Kavenegar.
 * - With KAVENEGAR_TEMPLATE: Verify Lookup (recommended, fastest delivery, template made in the Kavenegar panel).
 * - Without it: a plain SMS with our own text (optionally from KAVENEGAR_SENDER, else the account's default line).
 */
@Injectable()
export class SmsService {
  private readonly log = new Logger('SMS');

  async sendLoginCode(phone: string, code: string) {
    if (!config.kavenegarKey) {
      if (config.isProd) throw new ServiceUnavailableException({ message: 'سرویس پیامک تنظیم نشده است' });
      this.log.warn(`Kavenegar is not configured. Login code for ${phone}: ${code}`);
      return;
    }
    const base = `https://api.kavenegar.com/v1/${encodeURIComponent(config.kavenegarKey)}`;
    const params = new URLSearchParams({ receptor: phone });
    let url: string;
    if (config.kavenegarTemplate) {
      url = `${base}/verify/lookup.json`;
      params.set('token', code);
      params.set('template', config.kavenegarTemplate);
    } else {
      url = `${base}/sms/send.json`;
      params.set('message', `کد ورود شما به Konkurrenz: ${code}\nاین کد را به کسی ندهید.`);
      if (config.kavenegarSender) params.set('sender', config.kavenegarSender);
    }
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: params,
      signal: AbortSignal.timeout(8000),
    }).catch((e: Error) => {
      this.log.error(`Kavenegar request failed: ${e.message}`);
      return null;
    });
    if (!res || !res.ok) {
      // the response never contains the API key, but keep it short anyway
      const body = res ? await res.text().catch(() => '') : '';
      this.log.error(`Kavenegar error ${res?.status}: ${body.slice(0, 300)}`);
      throw new ServiceUnavailableException({ message: 'ارسال پیامک ناموفق بود. کمی بعد دوباره تلاش کنید.' });
    }
  }
}

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/** Accepts 0912…, 912…, +98912…, 0098912… and Persian/Arabic digits. Returns 09xxxxxxxxx or null. */
export function normalizePhone(input: string): string | null {
  let s = input
    .replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)))
    .replace(/[\s\-()]/g, '');
  s = s.replace(/^(\+98|0098|98)/, '0');
  if (/^9\d{9}$/.test(s)) s = '0' + s;
  return /^09\d{9}$/.test(s) ? s : null;
}
