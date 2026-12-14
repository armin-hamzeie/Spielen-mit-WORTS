# Frage.ir (Spielen mit WORTS)

مسابقه زنده آلمانی برای ۱ تا ۵ نفر (PWA اندروید). NestJS + Next.js + PostgreSQL + Redis.

## ساختار

- `apps/api` — بک‌اند NestJS (REST زیر `/api` و WebSocket زیر `/socket.io`)
- `apps/web` — فرانت Next.js (فارسی، راست‌به‌چپ)
- `docs/PRD.md` — سند محصول
- `docker-compose.yml`، `Dockerfile`، `deploy/nginx.conf.example` — استقرار

## اجرای محلی روی ویندوز (یک کلیک)

بدون Docker و بدون دانلود: از PostgreSQL (نسخه ۱۳ به بالا) و Redis (نسخه ۵ به بالا یا Memurai) که روی سیستم نصب است استفاده می‌کند. پیش‌نیاز دیگر: [Node.js 22](https://nodejs.org) و git.

| اسکریپت | کار |
| --- | --- |
| `local-start.cmd` | پکیج‌ها را نصب می‌کند، PostgreSQL و Redis خودتان را بررسی می‌کند (اگر سرویسشان خاموش باشد روشنشان می‌کند)، API را build می‌کند، پنجره «Frage API» و «Frage Web» را باز می‌کند و سایت را در مرورگر باز می‌کند. هر بار اجرا شود همه چیز را از نو روشن می‌کند. |
| `local-update.cmd` | `git pull` و بعد همان `local-start.cmd` (پکیج‌های جدید، build، مهاجرت دیتابیس، ری‌استارت). |
| `local-stop.cmd` | API و سایت را خاموش می‌کند. PostgreSQL و Redis فقط اگر خود اسکریپت روشنشان کرده باشد خاموش می‌شوند. با `local-stop.cmd --reset` داده‌های تستی Frage (دیتابیس `frage` و کلیدهای Frage در Redis) پاک می‌شود. |

- سایت: http://localhost:3100 و API: http://localhost:4100
- بار اول: شماره ادمین پرسیده می‌شود و تنظیمات در `.local\.env` ذخیره می‌شود (در گیت نمی‌رود). بعد یک بار نام کاربری و رمز ادمین PostgreSQL (معمولاً `postgres`) پرسیده می‌شود تا کاربر و دیتابیس جدای `frage` ساخته شود. این رمز ذخیره نمی‌شود.
- Frage دیتابیس، کاربر و پیشوند کلید Redis (`frage-local:`) جدا دارد و به داده‌های پروژه‌های دیگر دست نمی‌زند.
- پورت‌های پیش‌فرض ۵۴۳۲ و ۶۳۷۹ هستند. اگر فرق دارند، `DATABASE_URL` و `REDIS_URL` را در `.local\.env` عوض کنید.
- دیتابیس محلی خودکار با کلمه‌ها و سوال‌های تستی پر می‌شود.
- پیامک محلی ارسال نمی‌شود: با هر شماره وارد شوید، کد ۴ رقمی در پنجره «Frage API» چاپ می‌شود.

## اجرای محلی (توسعه)

نیازمندی‌ها: Node 22، pnpm 10، PostgreSQL 16 و Redis 7.

```bash
pnpm install
cp apps/api/.env.example apps/api/.env   # DATABASE_URL، REDIS_URL و ADMIN_PHONE را پر کنید
pnpm --filter api build && pnpm --filter api start   # پورت 4100
pnpm --filter web dev                                 # پورت 3100
```

بدون کلید کاوه‌نگار، در حالت توسعه کد ورود در لاگ API چاپ می‌شود.

## تست‌ها

```bash
pnpm --filter api lint && pnpm --filter api typecheck
pnpm --filter web lint && pnpm --filter web typecheck && pnpm --filter web build
node apps/api/test/e2e.mjs /path/to/api.log      # e2e بک‌اند، هر سه حالت بازی
cd apps/web && node e2e/ui.mjs /path/to/api.log   # e2e رابط کاربری با مرورگر واقعی
```

همه این‌ها در GitHub Actions (`.github/workflows/ci.yml`) هم اجرا می‌شوند.

## استقرار روی سرور

```bash
git clone <repo> worts && cd worts
cp .env.example .env      # رمز دیتابیس، ADMIN_PHONE، کلید و قالب کاوه‌نگار، WEB_ORIGIN
docker compose up -d --build
```

- همه چیز با نام `worts` است (کانتینرهای `worts-web`، `worts-api`، `worts-db`، `worts-redis`، شبکه `worts-net`) تا با پروژه‌های دیگر سرور تداخل نداشته باشد.
- فقط وب روی `127.0.0.1:${WORTS_WEB_PORT}` (پیش‌فرض 3100) باز است؛ دیتابیس و Redis هیچ پورتی بیرون نمی‌دهند.
- nginx را مطابق `deploy/nginx.conf.example` جلوی آن بگذارید (WebSocket لازم است).
- مهاجرت دیتابیس و داده اولیه هنگام بالا آمدن API خودکار انجام می‌شود.
- به‌روزرسانی: `git pull && docker compose up -d --build`.
- اعلان‌ها (دعوت به بازی و پیام دوستان) با Web Push کار می‌کنند و فقط روی **HTTPS** فعال می‌شوند. کلیدهای VAPID اگر در `.env` خالی باشند یک بار ساخته و در دیتابیس نگه داشته می‌شوند؛ سرور باید به اینترنت (سرویس پوش گوگل) دسترسی خروجی داشته باشد.

فایل `.env` هرگز نباید commit شود.
