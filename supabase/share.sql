-- Study Sprint deck links: run this in your Supabase project after setup.sql, media.sql and limits.sql
-- (SQL Editor → New query → paste → Run). It is safe to run again, and nothing is lost when you do.
--
-- What it does: a signed-in person can put a COPY of one deck (text only) on the server and give out a link to it. Anyone
-- with the link can read that copy, without an account. Nothing else of theirs can be read through it.
--   share_deck(deck, data)    makes the link for one of your decks, or replaces the copy behind the link it already has
--   my_shared_decks()         your own links
--   unshare_deck(link)        removes one of your links
--   unshare_all_decks()       removes all of them (used by "Delete my synced data")
--   get_shared_deck(link)     the copy behind a link, or null. The only one that works without signing in.
--
-- The table is in the schema "private", which the API doesn't serve: nobody can list the links or read the table, only call the
-- functions above. A link's id is random (122 bits), so it can't be guessed. The nightly backup leaves this table out on purpose:
-- it holds only copies, and a removed link is then really gone. (After a restore, people make their links again.)
--
-- Limits: 1.2 MB and 5,000 cards per link; 20 links and 5 MB per person; 30 MB for everybody together.
-- To change the last one:   update private.app_config_values set value = '52428800' where key = 'share_total_bytes';
--
-- TO REMOVE A BAD LINK (the id is the part after #/shared/ ):
--   delete from private.shared_decks where id = 'PASTE-THE-ID' returning name, user_id;
-- To stop ALL links from opening (run this file again to switch them back on):
--   revoke execute on function public.get_shared_deck(text) from anon, authenticated;

create table if not exists private.shared_decks (
  id         text        primary key default replace(gen_random_uuid()::text, '-', ''),
  user_id    uuid        not null references auth.users (id) on delete cascade,       -- deleting the account removes its links
  deck_id    text        not null check (octet_length(deck_id) between 1 and 200),    -- the deck's id in the app
  name       text        not null,
  cards      integer     not null,
  bytes      bigint      not null,
  data       jsonb       not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, deck_id)
);
alter table private.shared_decks enable row level security;
revoke all on private.shared_decks from public, anon, authenticated;

insert into private.app_config_values (key, value) values ('share_total_bytes', '31457280') on conflict (key) do nothing;

create or replace function public.share_deck(deck text, data jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); size bigint; n integer; others bigint; links integer; everybody bigint; cap bigint; link text;
begin
  if uid is null then raise exception 'Not signed in' using errcode = '28000'; end if;
  size := octet_length(data::text);
  if size > 1200000 then raise exception 'share_too_big' using errcode = '54000'; end if;
  if coalesce(octet_length(deck), 0) not between 1 and 200
     or coalesce(jsonb_typeof(data), '') <> 'object'
     or coalesce(jsonb_typeof(data -> 'cards'), '') <> 'array'
     or coalesce(data ->> 'name', '') = '' then
    raise exception 'share_bad' using errcode = '22023';
  end if;
  n := jsonb_array_length(data -> 'cards');
  if n = 0 then raise exception 'share_bad' using errcode = '22023'; end if;
  if n > 5000 then raise exception 'share_too_big' using errcode = '54000'; end if;

  -- One at a time for the whole project, so that two people at once can't both take the last of the space.
  perform pg_advisory_xact_lock(hashtextextended('shared_decks', 2));
  select count(*), coalesce(sum(s.bytes), 0) into links, others
    from private.shared_decks s where s.user_id = uid and s.deck_id <> deck;
  if links >= 20 or others + size > 5242880 then raise exception 'share_limit' using errcode = '54000'; end if;
  select coalesce(sum(s.bytes), 0) into everybody
    from private.shared_decks s where not (s.user_id = uid and s.deck_id = deck);
  select v.value::bigint into cap from private.app_config_values v where v.key = 'share_total_bytes';
  if everybody + size > coalesce(cap, 31457280) then raise exception 'share_full' using errcode = '54000'; end if;

  insert into private.shared_decks as s (user_id, deck_id, name, cards, bytes, data)
    values (uid, deck, left(data ->> 'name', 200), n, size, data)
  on conflict (user_id, deck_id) do update
    set name = excluded.name, cards = excluded.cards, bytes = excluded.bytes, data = excluded.data, updated_at = now()
  returning s.id into link;
  return link;
end;
$$;

create or replace function public.my_shared_decks() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'deck', s.deck_id, 'name', s.name, 'cards', s.cards) order by s.updated_at desc), '[]'::jsonb)
  from private.shared_decks s where s.user_id = (select auth.uid());
$$;

create or replace function public.unshare_deck(link text) returns void
language sql volatile security definer set search_path = '' as $$
  delete from private.shared_decks s where s.id = link and s.user_id = (select auth.uid());
$$;

create or replace function public.unshare_all_decks() returns void
language sql volatile security definer set search_path = '' as $$
  delete from private.shared_decks s where s.user_id = (select auth.uid());
$$;

create or replace function public.get_shared_deck(link text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select s.data from private.shared_decks s where s.id = link;
$$;

revoke all on function public.share_deck(text, jsonb), public.my_shared_decks(), public.unshare_deck(text), public.unshare_all_decks(),
  public.get_shared_deck(text) from public, anon, authenticated;
grant execute on function public.share_deck(text, jsonb), public.my_shared_decks(), public.unshare_deck(text), public.unshare_all_decks() to authenticated;
grant execute on function public.get_shared_deck(text) to anon, authenticated;

insert into private.schema_log (file, version) values ('share.sql', 1);

-- Status: every line should say ok.
select * from (values
  (1, 'visitors can open a link', case when has_function_privilege('anon', 'public.get_shared_deck(text)', 'EXECUTE') then 'yes' else 'no' end,
      case when has_function_privilege('anon', 'public.get_shared_deck(text)', 'EXECUTE') then 'ok' else 'NO' end),
  (2, 'visitors can make a link', case when has_function_privilege('anon', 'public.share_deck(text, jsonb)', 'EXECUTE') then 'yes' else 'no' end,
      case when has_function_privilege('anon', 'public.share_deck(text, jsonb)', 'EXECUTE') then 'NO: should be no' else 'ok' end),
  (3, 'anyone can read the table directly',
      case when has_table_privilege('anon', 'private.shared_decks', 'SELECT') or has_table_privilege('authenticated', 'private.shared_decks', 'SELECT') then 'yes' else 'no' end,
      case when has_table_privilege('anon', 'private.shared_decks', 'SELECT') or has_table_privilege('authenticated', 'private.shared_decks', 'SELECT') then 'NO: should be no' else 'ok' end),
  (4, 'links now / MB used', (select count(*) || ' / ' || round(coalesce(sum(s.bytes), 0) / 1048576.0, 1) from private.shared_decks s), 'ok')
) as status(n, what, value, result) order by n;
