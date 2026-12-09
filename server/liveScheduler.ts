// DeutschFlow Live Community — scheduled-session engine (owner request).
// A REAL minute-by-minute job over the shared Express server:
//   1. ACTIVATION — a scheduled room whose time has arrived flips to 'live'
//      automatically; host and students get an inbox notification, device
//      push and a WebSocket nudge so the room is joinable immediately.
//   2. 30-MINUTE REMINDER — every participant of a session starting in
//      ~30 minutes receives a scheduled reminder exactly once (the
//      reminder_30_sent flag on the room row makes that structurally
//      impossible to duplicate).
// This replaces the previous "no pre-scheduled reminder" limitation.

import { isDatabaseConfigured, query, tryQuery } from './db/pool.js';
import { pushInbox } from './liveCommunity.js';
import { notifyUser } from './liveSignaling.js';

let started = false;

export function startLiveScheduler(): void {
  if (started) return;
  started = true;

  const tick = async (): Promise<void> => {
    if (!isDatabaseConfigured()) return;

    // ---- 1) reminders ~30 minutes ahead (once per room) ----
    try {
      const due = await query<{ id: string; title: string; owner_id: string; scheduled_at: string; class_id: number | null }>(
        `SELECT id, title, owner_id, scheduled_at, class_id FROM live_rooms
         WHERE status = 'scheduled' AND reminder_30_sent = false
           AND scheduled_at BETWEEN now() + interval '28 minutes' AND now() + interval '32 minutes'
         LIMIT 20`
      );
      for (const room of due.rows) {
        const claimed = await tryQuery(
          `UPDATE live_rooms SET reminder_30_sent = true WHERE id = $1 AND reminder_30_sent = false`,
          [room.id]
        );
        if ((claimed?.rowCount || 0) === 0) continue; // another tick claimed it
        const audience = new Set<string>([room.owner_id]);
        if (room.class_id) {
          const students = await tryQuery<{ student_id: string }>(
            `SELECT student_id FROM live_class_students WHERE class_id = $1 AND status = 'active'`,
            [room.class_id]
          );
          for (const st of students?.rows || []) audience.add(st.student_id);
        }
        for (const userId of audience) {
          await pushInbox(userId, 'live-reminder',
            '⏰ تذكير جلسة التحدث',
            `«${room.title}» تبدأ بعد ~30 دقيقة — جهّز ميكروفونك.`,
            { roomId: room.id, title: room.title, startsAt: room.scheduled_at, reminder: '30m' });
        }
      }
    } catch {
      // reminder pass failure — next tick retries safely
    }

    // ---- 2) activation at start time ----
    try {
      const ready = await query<{ id: string; title: string; owner_id: string; class_id: number | null }>(
        `SELECT id, title, owner_id, class_id FROM live_rooms
         WHERE status = 'scheduled' AND scheduled_at <= now()
         LIMIT 20`
      );
      for (const room of ready.rows) {
        const claimed = await tryQuery(
          `UPDATE live_rooms SET status = 'live', started_at = now(), updated_at = now()
           WHERE id = $1 AND status = 'scheduled'`,
          [room.id]
        );
        if ((claimed?.rowCount || 0) === 0) continue;
        const audience = new Set<string>([room.owner_id]);
        if (room.class_id) {
          const students = await tryQuery<{ student_id: string }>(
            `SELECT student_id FROM live_class_students WHERE class_id = $1 AND status = 'active'`,
            [room.class_id]
          );
          for (const st of students?.rows || []) audience.add(st.student_id);
        }
        for (const userId of audience) {
          await pushInbox(userId, 'live-room', '🎙️ الجلسة بدأت الآن',
            `«${room.title}» صارت مفتوحة — انضم الآن من الغرف الحية.`,
            { roomId: room.id, title: room.title, activated: true });
          notifyUser(userId, { type: 'live_room_activated', roomId: room.id, title: room.title });
        }
      }
    } catch {
      // activation pass failure — next tick retries safely
    }
  };

  const run = (): void => {
    void tick().catch(() => undefined);
  };
  run();
  const timer = setInterval(run, 60_000);
  timer.unref();
  console.log('[live] scheduler started (activation + 30-minute reminders)');
}
