import { PGlite } from '@electric-sql/pglite';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

/** Only Supabase infrastructure is shimmed. Every business function comes from the shipped migration. */
export class DatabaseHarness {
  db = new PGlite();
  migration = resolve(process.cwd(), 'legacy/supabase/migrations/202609290001_reading.sql');

  async start() {
    await this.db.exec(`
      create role authenticated nologin;
      create role anon nologin;
      create schema auth;
      create table auth.users (id uuid primary key, is_anonymous boolean not null default true);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      grant usage on schema auth to authenticated, anon;
      grant execute on function auth.uid() to authenticated, anon;
      create schema realtime;
      create table realtime.messages (
        id bigint generated always as identity primary key, topic text not null,
        extension text not null, event text, payload jsonb, private boolean default true
      );
      alter table realtime.messages enable row level security;
      create function realtime.topic() returns text language sql stable as $$
        select current_setting('realtime.topic', true)
      $$;
      create function realtime.send(payload jsonb, event text, topic text, private boolean default true)
      returns void language sql as $$
        insert into realtime.messages (payload, event, topic, extension, private)
        values ($1, $2, $3, 'broadcast', $4)
      $$;
      grant usage on schema realtime to authenticated;
      grant select, insert on realtime.messages to authenticated;
      grant usage on sequence realtime.messages_id_seq to authenticated;
      grant execute on function realtime.topic() to authenticated;
    `);
    if (existsSync(this.migration)) await this.apply();
  }

  async apply() { await this.db.exec(readFileSync(this.migration, 'utf8')); }
  async reset() {
    await this.db.exec('truncate auth.users cascade;');
    if ((await this.db.query<{ table: string | null }>("select to_regclass('public.profiles')::text as table")).rows[0]?.table) {
      await this.db.exec('truncate public.profiles cascade; truncate realtime.messages restart identity;');
      await this.db.exec("delete from public.rooms where owner_id is null; insert into public.rooms(id,name,capacity,visibility) values ('00000000-0000-4000-8000-000000000001','窗边共读书房',10,'public'); insert into public.room_seats(room_id,seat_no) select '00000000-0000-4000-8000-000000000001',generate_series(1,10);");
    }
  }
  async user(index: number, anonymous = true) {
    const id = `10000000-0000-4000-8000-${index.toString().padStart(12, '0')}`;
    await this.db.query('insert into auth.users(id,is_anonymous) values ($1,$2) on conflict do nothing', [id, anonymous]);
    return id;
  }
  async as<T>(userId: string | null, sql: string, params: unknown[] = []): Promise<T[]> {
    return this.db.transaction(async tx => {
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [userId ?? '']);
      await tx.exec('set local role authenticated;');
      return (await tx.query<T>(sql, params)).rows;
    });
  }
  async rpc<T = any>(userId: string | null, name: string, params: unknown[] = []): Promise<T> {
    // Name comes only from checked-in test literals, values always use bind parameters.
    const result = await this.as<{ result: T }>(userId, `select public.${name}(${params.map((_, i) => `$${i + 1}`).join(',')}) as result`, params);
    return result[0].result;
  }
  async age(visitId: string, seconds: number) {
    await this.db.query("update public.reading_visits set last_confirmed_at=clock_timestamp()-($2 * interval '1 second'), lease_until=clock_timestamp()+interval '45 seconds' where id=$1", [visitId, seconds]);
  }
  async command(user: string, visit: { id: string; epoch: string; seq: number }, action: string, seat: number | null = null, activity = false) {
    return this.rpc(user, 'reading_command', [visit.id, visit.epoch, visit.seq + 1, action, seat, activity]);
  }
}

export const PUBLIC_ROOM = '00000000-0000-4000-8000-000000000001';
export const CLIENT_A = '20000000-0000-4000-8000-000000000001';
export const CLIENT_B = '20000000-0000-4000-8000-000000000002';
