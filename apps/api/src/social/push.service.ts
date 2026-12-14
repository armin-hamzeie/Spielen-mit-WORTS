import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { eq, inArray } from 'drizzle-orm';
import webpush from 'web-push';
import { config } from '../config';
import { DB, Db } from '../db/db';
import { appMeta, pushSubscriptions } from '../db/schema';

export interface PushPayload {
  title: string;
  body: string;
  /** page to open when the notification is tapped */
  url: string;
  /** notifications with the same tag replace each other */
  tag?: string;
}

/**
 * Web Push (works for the installed Android PWA even when the app is closed).
 * VAPID keys come from the env, or are generated once and kept in the database,
 * so no setup is needed on the server.
 */
@Injectable()
export class PushService implements OnModuleInit {
  private readonly log = new Logger('Push');
  publicKey = '';

  constructor(@Inject(DB) private readonly db: Db) {}

  async onModuleInit() {
    let keys = config.vapidPublicKey && config.vapidPrivateKey ? { publicKey: config.vapidPublicKey, privateKey: config.vapidPrivateKey } : null;
    if (!keys) {
      const [row] = await this.db.select().from(appMeta).where(eq(appMeta.key, 'vapid'));
      if (row) keys = JSON.parse(row.value);
      else {
        keys = webpush.generateVAPIDKeys();
        await this.db.insert(appMeta).values({ key: 'vapid', value: JSON.stringify(keys) }).onConflictDoNothing();
        const [again] = await this.db.select().from(appMeta).where(eq(appMeta.key, 'vapid'));
        keys = JSON.parse(again.value);
      }
    }
    webpush.setVapidDetails(config.vapidSubject, keys!.publicKey, keys!.privateKey);
    this.publicKey = keys!.publicKey;
  }

  async subscribe(userId: string, sub: { endpoint: string; p256dh: string; auth: string }) {
    await this.db
      .insert(pushSubscriptions)
      .values({ ...sub, userId })
      .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { userId, p256dh: sub.p256dh, auth: sub.auth } });
  }

  async unsubscribe(endpoint: string) {
    await this.db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint));
  }

  async hasSubscription(userId: string) {
    const rows = await this.db.select({ e: pushSubscriptions.endpoint }).from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId)).limit(1);
    return rows.length > 0;
  }

  /** Fire-and-forget: never blocks or fails the caller. */
  send(userIds: string[], payload: PushPayload) {
    if (!userIds.length) return;
    this.deliver(userIds, payload).catch((e) => this.log.warn(`push failed: ${e?.message ?? e}`));
  }

  private async deliver(userIds: string[], payload: PushPayload) {
    const subs = await this.db.select().from(pushSubscriptions).where(inArray(pushSubscriptions.userId, userIds));
    const dead: string[] = [];
    await Promise.all(
      subs.map((s) =>
        webpush
          .sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 3600, urgency: 'high' })
          .catch((e: { statusCode?: number; message?: string }) => {
            if (e.statusCode === 404 || e.statusCode === 410) dead.push(s.endpoint);
            else this.log.warn(`push to ${s.userId} failed: ${e.statusCode ?? ''} ${e.message ?? ''}`);
          }),
      ),
    );
    if (dead.length) await this.db.delete(pushSubscriptions).where(inArray(pushSubscriptions.endpoint, dead));
  }
}
