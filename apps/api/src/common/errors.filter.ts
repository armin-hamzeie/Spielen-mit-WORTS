import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { Request, Response } from 'express';

/** Finds a Postgres / Node error code, also when the driver wrapped the error (drizzle puts it in `cause`). */
function codeOf(err: unknown): string | undefined {
  for (let e = err as { code?: unknown; cause?: unknown } | undefined, i = 0; e && i < 4; e = e.cause as typeof e, i++) {
    if (typeof e.code === 'string') return e.code;
  }
  return undefined;
}

function textOf(err: unknown): string {
  const parts: string[] = [];
  for (let e = err as { message?: unknown; cause?: unknown } | undefined, i = 0; e && i < 4; e = e.cause as typeof e, i++) {
    if (typeof e.message === 'string') parts.push(e.message);
  }
  return parts.join(' | ');
}

/** Turns known database / infrastructure failures into clear Persian messages. */
export function describeError(err: unknown): { status: number; message: string; code: string } | null {
  const code = codeOf(err) ?? '';
  const text = textOf(err);
  if (code === '23505') return { status: HttpStatus.CONFLICT, message: 'این مورد قبلاً ثبت شده است (تکراری)', code: 'DUPLICATE' };
  if (code === '23503') return { status: HttpStatus.BAD_REQUEST, message: 'مورد مرتبط پیدا نشد', code: 'MISSING_REFERENCE' };
  if (code === '22001') return { status: HttpStatus.BAD_REQUEST, message: 'متن وارد شده بیش از حد طولانی است', code: 'TOO_LONG' };
  if (code === '53100' || code === 'ENOSPC' || /No space left on device/i.test(text) || /MISCONF/.test(text))
    return { status: HttpStatus.SERVICE_UNAVAILABLE, message: 'فضای دیسک سرور پر است؛ ذخیره انجام نشد', code: 'DISK_FULL' };
  if (code === '25006') return { status: HttpStatus.SERVICE_UNAVAILABLE, message: 'پایگاه داده فعلاً فقط‌خواندنی است', code: 'READ_ONLY' };
  if (['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', '57P01', '57P03', '53300'].includes(code) || /Connection terminated|connection timeout|Connection is closed/i.test(text))
    return { status: HttpStatus.SERVICE_UNAVAILABLE, message: 'ارتباط با پایگاه داده برقرار نشد؛ دوباره تلاش کنید', code: 'DB_UNAVAILABLE' };
  return null;
}

/**
 * Every unexpected error is logged with method, path, database code and stack under a short reference,
 * and the client gets a readable Persian message with that reference instead of "Internal server error".
 */
@Catch()
export class ErrorsFilter implements ExceptionFilter {
  private readonly log = new Logger('Errors');

  catch(err: unknown, host: ArgumentsHost) {
    if (host.getType() !== 'http') throw err;
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();
    if (res.headersSent) return;

    if (err instanceof HttpException) {
      const body = err.getResponse();
      res.status(err.getStatus()).json(typeof body === 'string' ? { statusCode: err.getStatus(), message: body } : body);
      return;
    }

    const ref = randomBytes(3).toString('hex');
    const known = describeError(err);
    const stack = err instanceof Error ? err.stack : String(err);
    this.log.error(`[${ref}] ${req.method} ${req.originalUrl} -> ${known?.code ?? 'UNEXPECTED'} (db code ${codeOf(err) ?? '-'}): ${textOf(err)}\n${stack}`);
    const status = known?.status ?? HttpStatus.INTERNAL_SERVER_ERROR;
    res.status(status).json({
      statusCode: status,
      code: known?.code ?? 'INTERNAL',
      ref,
      message: `${known?.message ?? 'خطای داخلی سرور'} (کد پیگیری: ${ref})`,
    });
  }
}
