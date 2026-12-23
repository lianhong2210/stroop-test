-- Versus becomes a race: both players see the same question at the same
-- moment, and the first correct answer takes the point. Two minutes, no
-- question count, all four modes.
--
-- Replaces the first version, where each player ran through the words alone.
-- Matches only live for a day, so the tables are simply rebuilt.
--
-- Who calls what:
--   versus Edge Function (service role)   create, join, ready
--   players directly (anon key)           sync, buzz, quit, leave
-- Answers skip the Edge Function because every millisecond counts. Those four
-- need the player's secret seat token, and tell them nothing but their match.

drop function public.versus_snapshot(uuid, int);
drop function public.versus_settle(uuid);
drop function public.versus_create(uuid, text, text, text, int);
drop function public.versus_join(text, uuid, text, text);
drop function public.versus_sync(text);
drop function public.versus_ready(text, int, bigint, int, int);
drop function public.versus_finish(text, int, text, int, int, jsonb, text);
drop function public.versus_leave(text);
drop table public.versus_players;
drop table public.versus_matches;

create table public.versus_matches (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z2-9]{6}$'),
  host_id uuid not null references auth.users (id) on delete cascade,
  mode text not null check (mode in ('easy', 'normal', 'hard', 'overload')),
  -- Name of the live-update channel. Only the two players are told it.
  topic uuid not null default gen_random_uuid(),
  status text not null default 'lobby'
    check (status in ('lobby', 'playing', 'finished', 'closed')),
  -- Goes up with every rematch, so late messages can't hit the wrong game.
  round int not null default 0,
  -- [{ word, ink, order, labelInks }]. Players only get the current one.
  questions jsonb,
  -- Time to answer one question.
  question_ms int,
  ends_at timestamptz,
  -- Current question (from 0) and when it appears.
  q int not null default 0,
  q_at timestamptz,
  -- Who took the previous question: a seat, or null if nobody did.
  last_winner smallint,
  created_at timestamptz not null default now(),
  active_at timestamptz not null default now()
);

create index versus_matches_host_idx on public.versus_matches (host_id, created_at desc);
create index versus_matches_created_idx on public.versus_matches (created_at);

create table public.versus_players (
  match_id uuid not null references public.versus_matches (id) on delete cascade,
  seat smallint not null check (seat in (1, 2)),
  user_id uuid references auth.users (id) on delete cascade,
  name text not null check (name ~ '^[A-Za-z0-9_-]{3,16}$'),
  token_hash text not null unique,
  ready boolean not null default false,
  seen_at timestamptz not null default now(),
  left_at timestamptz,
  -- This game.
  score int not null default 0,
  wrong int not null default 0,
  rt_sum bigint not null default 0,
  -- The question this player got wrong, and so is locked out of.
  out_q int,
  gave_up boolean not null default false,
  primary key (match_id, seat)
);

create index versus_players_user_idx on public.versus_players (user_id);

alter table public.versus_matches enable row level security;
alter table public.versus_players enable row level security;
revoke all on public.versus_matches, public.versus_players from anon, authenticated;

-------------------------------------------------------------------------------
-- helpers (not callable from outside)
-------------------------------------------------------------------------------

create function public.versus_hash(p_token text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
$$;

create function public.versus_ms(p_at timestamptz)
returns double precision
language sql
immutable
set search_path = ''
as $$
  select (extract(epoch from p_at) * 1000)::double precision;
$$;

-- The match as one player sees it. Taken while the match row is locked, so a
-- newer state always has a higher `at`.
create function public.versus_snapshot(p_match uuid, p_seat int)
returns jsonb
language sql
volatile
set search_path = ''
as $$
  select jsonb_build_object(
    'at', public.versus_ms(clock_timestamp()),
    'code', m.code,
    'mode', m.mode,
    'topic', m.topic,
    'status', m.status,
    'round', m.round,
    'seat', p_seat,
    'endsAt', public.versus_ms(m.ends_at),
    'q', m.q,
    'qAt', public.versus_ms(m.q_at),
    'question', case when m.status = 'playing' then m.questions -> m.q end,
    'last', case when m.q > 0 then jsonb_build_object(
      'winner', m.last_winner,
      'ink', m.questions -> (m.q - 1) ->> 'ink'
    ) end,
    'players', (
      select jsonb_agg(jsonb_build_object(
        'seat', p.seat,
        'name', p.name,
        'guest', p.user_id is null,
        'ready', p.ready,
        'present', p.left_at is null
          and p.seen_at > clock_timestamp() - interval '20 seconds',
        'left', p.left_at is not null,
        'score', p.score,
        'wrong', p.wrong,
        'avgRtMs', case when p.score + p.wrong > 0
          then round(p.rt_sum::numeric / (p.score + p.wrong)) end,
        'out', p.out_q is not distinct from m.q,
        'gaveUp', p.gave_up
      ) order by p.seat)
      from public.versus_players p
      where p.match_id = m.id
    )
  )
  from public.versus_matches m
  where m.id = p_match;
$$;

-- Move on to the next question, after a pause to show who took this one.
create function public.versus_next(p_match uuid, p_winner int)
returns void
language sql
volatile
set search_path = ''
as $$
  update public.versus_matches
    set q = q + 1,
        q_at = clock_timestamp() + interval '1300 milliseconds',
        last_winner = p_winner
    where id = p_match;
$$;

-- Lock a match and bring it up to date: end it when time is up or someone
-- gave up, skip a question nobody answered, close it if unused for an hour.
create function public.versus_settle(p_match uuid)
returns public.versus_matches
language plpgsql
volatile
set search_path = ''
as $$
declare
  m public.versus_matches;
begin
  select * into m from public.versus_matches where id = p_match for update;
  if m.status = 'playing' then
    if clock_timestamp() >= m.ends_at
      or m.q >= jsonb_array_length(m.questions)
      or exists (
        select 1 from public.versus_players p where p.match_id = m.id and p.gave_up
      )
    then
      update public.versus_matches
        set status = 'finished', active_at = now()
        where id = m.id
        returning * into m;
    -- A little longer than the players' own timers, for answers on their way.
    elsif clock_timestamp() > m.q_at + (m.question_ms + 400) * interval '1 millisecond' then
      perform public.versus_next(m.id, null);
      select * into m from public.versus_matches where id = p_match;
    end if;
  elsif m.status in ('lobby', 'finished') and m.active_at < now() - interval '1 hour' then
    update public.versus_matches set status = 'closed' where id = m.id returning * into m;
  end if;
  return m;
end;
$$;

-------------------------------------------------------------------------------
-- called by the versus Edge Function
-------------------------------------------------------------------------------

create function public.versus_create(
  p_user uuid, p_mode text, p_code text, p_token text, p_max int
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_match uuid;
  v_name text;
begin
  delete from public.versus_matches where created_at < now() - interval '1 day';
  if exists (select 1 from public.banned_players where user_id = p_user) then
    return jsonb_build_object('error', 'banned');
  end if;
  if (
    select count(*) from public.versus_matches
    where host_id = p_user and created_at > now() - interval '1 hour'
  ) >= p_max then
    return jsonb_build_object('error', 'too_many');
  end if;
  select username into v_name from public.profiles where id = p_user;
  if v_name is null then
    return jsonb_build_object('error', 'no_profile');
  end if;
  insert into public.versus_matches (code, host_id, mode)
    values (p_code, p_user, p_mode)
    on conflict (code) do nothing
    returning id into v_match;
  if v_match is null then
    return jsonb_build_object('error', 'code_taken');
  end if;
  insert into public.versus_players (match_id, seat, user_id, name, token_hash)
    values (v_match, 1, p_user, v_name, public.versus_hash(p_token));
  return public.versus_snapshot(v_match, 1);
end;
$$;

-- Take seat 2. A signed-in friend plays under their username; a guest under
-- the nickname they typed (checked by the Edge Function).
create function public.versus_join(
  p_code text, p_user uuid, p_name text, p_token text
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  m public.versus_matches;
  v_name text := p_name;
begin
  select * into m from public.versus_matches where code = p_code;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  m := public.versus_settle(m.id);
  if m.id is null or m.status = 'closed' then
    return jsonb_build_object('error', 'not_found');
  end if;
  if p_user is not null then
    select username into v_name from public.profiles where id = p_user;
  end if;
  if v_name is null then
    return jsonb_build_object('error', 'no_profile');
  end if;
  -- A friend who closed the tab before the match began gives up the seat.
  if m.status = 'lobby' then
    delete from public.versus_players
      where match_id = m.id and seat = 2 and seen_at < now() - interval '45 seconds';
  end if;
  if exists (select 1 from public.versus_players where match_id = m.id and seat = 2) then
    return jsonb_build_object('error', 'full');
  end if;
  if m.status <> 'lobby' then
    return jsonb_build_object('error', 'not_found');
  end if;
  insert into public.versus_players (match_id, seat, user_id, name, token_hash)
    values (m.id, 2, p_user, v_name, public.versus_hash(p_token));
  update public.versus_matches set active_at = now() where id = m.id;
  return public.versus_snapshot(m.id, 2);
end;
$$;

-- Ready for the first game or a rematch. When both are, the game starts.
create function public.versus_ready(
  p_token text, p_round int, p_questions jsonb,
  p_lead_ms int, p_question_ms int, p_total_ms int
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  me public.versus_players;
  m public.versus_matches;
  v_start timestamptz;
begin
  select * into me from public.versus_players
    where token_hash = public.versus_hash(p_token);
  if not found then
    return null;
  end if;
  m := public.versus_settle(me.match_id);
  if m.status in ('lobby', 'finished') and m.round = p_round then
    update public.versus_players
      set ready = true, seen_at = now()
      where match_id = m.id and seat = me.seat and left_at is null;
    if (
      select count(*) from public.versus_players
      where match_id = m.id and ready and left_at is null
    ) = 2 then
      update public.versus_players
        set ready = false, score = 0, wrong = 0, rt_sum = 0, out_q = null, gave_up = false
        where match_id = m.id;
      v_start := clock_timestamp() + p_lead_ms * interval '1 millisecond';
      update public.versus_matches
        set status = 'playing', round = round + 1, questions = p_questions,
            question_ms = p_question_ms, q = 0, q_at = v_start, last_winner = null,
            ends_at = v_start + p_total_ms * interval '1 millisecond', active_at = now()
        where id = m.id;
    end if;
  end if;
  return public.versus_snapshot(m.id, me.seat);
end;
$$;

-------------------------------------------------------------------------------
-- called by the players, proved by their seat token
-------------------------------------------------------------------------------

-- The player is still here; returns the match, or null for an unknown token.
create function public.versus_sync(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.versus_players;
begin
  select * into me from public.versus_players
    where token_hash = public.versus_hash(p_token);
  if not found then
    return null;
  end if;
  perform public.versus_settle(me.match_id);
  if me.seen_at < now() - interval '3 seconds' then
    update public.versus_players set seen_at = now()
      where match_id = me.match_id and seat = me.seat;
  end if;
  return public.versus_snapshot(me.match_id, me.seat);
end;
$$;

-- Answer the current question. The match row is locked, so of two answers
-- exactly one is first. Right: take the point and move on. Wrong: locked out
-- until the next question, which comes at once if both are out.
--
-- `p_rt_ms` is the reaction time measured on the player's screen, so a slow
-- connection doesn't inflate the average. It can't exceed the server's time.
create function public.versus_buzz(
  p_token text, p_round int, p_q int, p_pick text, p_rt_ms int
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.versus_players;
  m public.versus_matches;
  v_elapsed int;
  v_rt int;
begin
  select * into me from public.versus_players
    where token_hash = public.versus_hash(p_token);
  if not found then
    return null;
  end if;
  m := public.versus_settle(me.match_id);
  -- Read again now that the match is locked.
  select * into me from public.versus_players
    where match_id = me.match_id and seat = me.seat;
  if m.status = 'playing' and m.round = p_round and m.q = p_q
    and me.out_q is distinct from m.q and me.left_at is null
    and clock_timestamp() >= m.q_at
  then
    v_elapsed := (extract(epoch from clock_timestamp() - m.q_at) * 1000)::int;
    v_rt := greatest(least(coalesce(p_rt_ms, v_elapsed), v_elapsed), 0);
    -- Nobody reads a colour in under 150 ms: that's a guess, or a script.
    if v_elapsed >= 150 and p_pick = m.questions -> m.q ->> 'ink' then
      update public.versus_players
        set score = score + 1, rt_sum = rt_sum + v_rt
        where match_id = m.id and seat = me.seat;
      perform public.versus_next(m.id, me.seat);
    else
      update public.versus_players
        set wrong = wrong + 1, rt_sum = rt_sum + v_rt, out_q = m.q
        where match_id = m.id and seat = me.seat;
      if not exists (
        select 1 from public.versus_players
        where match_id = m.id and out_q is distinct from m.q
      ) then
        perform public.versus_next(m.id, null);
      end if;
    end if;
  end if;
  return public.versus_snapshot(m.id, me.seat);
end;
$$;

-- Give up this game. The other player wins; a rematch is still possible.
create function public.versus_quit(p_token text, p_round int)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.versus_players;
  m public.versus_matches;
begin
  select * into me from public.versus_players
    where token_hash = public.versus_hash(p_token);
  if not found then
    return null;
  end if;
  m := public.versus_settle(me.match_id);
  if m.status = 'playing' and m.round = p_round then
    update public.versus_players set gave_up = true
      where match_id = m.id and seat = me.seat;
    perform public.versus_settle(m.id);
  end if;
  return public.versus_snapshot(m.id, me.seat);
end;
$$;

-- Leave for good. In the lobby a friend frees their seat and a host closes
-- the match; during a game it also gives up.
create function public.versus_leave(p_token text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.versus_players;
  m public.versus_matches;
begin
  select * into me from public.versus_players
    where token_hash = public.versus_hash(p_token);
  if not found then
    return;
  end if;
  m := public.versus_settle(me.match_id);
  if m.status = 'lobby' and me.seat = 2 then
    delete from public.versus_players where match_id = m.id and seat = 2;
    return;
  end if;
  update public.versus_players
    set left_at = now(), ready = false, gave_up = gave_up or m.status = 'playing'
    where match_id = m.id and seat = me.seat;
  if m.status = 'lobby' then
    update public.versus_matches set status = 'closed' where id = m.id;
  else
    perform public.versus_settle(m.id);
  end if;
end;
$$;

revoke execute on function
  public.versus_hash(text),
  public.versus_ms(timestamptz),
  public.versus_snapshot(uuid, int),
  public.versus_next(uuid, int),
  public.versus_settle(uuid),
  public.versus_create(uuid, text, text, text, int),
  public.versus_join(text, uuid, text, text),
  public.versus_ready(text, int, jsonb, int, int, int),
  public.versus_sync(text),
  public.versus_buzz(text, int, int, text, int),
  public.versus_quit(text, int),
  public.versus_leave(text)
from public, anon, authenticated;

grant execute on function
  public.versus_hash(text),
  public.versus_ms(timestamptz),
  public.versus_snapshot(uuid, int),
  public.versus_next(uuid, int),
  public.versus_settle(uuid),
  public.versus_create(uuid, text, text, text, int),
  public.versus_join(text, uuid, text, text),
  public.versus_ready(text, int, jsonb, int, int, int)
to service_role;

grant execute on function
  public.versus_sync(text),
  public.versus_buzz(text, int, int, text, int),
  public.versus_quit(text, int),
  public.versus_leave(text)
to anon, authenticated, service_role;
