-- Versus: private 1v1 matches by invite link.
--
--   versus_matches    one row per match: invite code, mode, seed, start time
--   versus_players    seat 1 is the host (signed in), seat 2 the friend
--                     (signed in, or a guest with a nickname)
--   versus_attempts   recent joins per hashed IP, for the rate limit
--
-- Guests have no account, so a seat is proved by a random token. Only its hash
-- is stored. Everything goes through the functions below, which only the
-- `versus` Edge Function (service role) may call. Matches never touch the
-- leaderboard, and are deleted a day after they were created (the next time
-- anyone creates one).

create table public.versus_matches (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z2-9]{6}$'),
  host_id uuid not null references auth.users (id) on delete cascade,
  mode text not null check (mode in ('easy', 'normal', 'hard')),
  -- Name of the live-update channel. Only the two players are told it.
  topic uuid not null default gen_random_uuid(),
  status text not null default 'lobby'
    check (status in ('lobby', 'playing', 'finished', 'closed')),
  -- Goes up with every rematch, so late messages can't hit the wrong game.
  round int not null default 0,
  seed bigint check (seed between 0 and 4294967295),
  starts_at timestamptz,
  deadline_at timestamptz,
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
  -- This round's result; null while still playing.
  outcome text check (outcome in ('scored', 'forfeit', 'rejected')),
  score int,
  avg_rt_ms int,
  answers jsonb,
  reject_reason text,
  primary key (match_id, seat)
);

create index versus_players_user_idx on public.versus_players (user_id);

create table public.versus_attempts (
  ip_hash text not null,
  at timestamptz not null default now()
);

create index versus_attempts_idx on public.versus_attempts (ip_hash, at);

alter table public.versus_matches enable row level security;
alter table public.versus_players enable row level security;
alter table public.versus_attempts enable row level security;
revoke all on public.versus_matches, public.versus_players, public.versus_attempts
  from anon, authenticated;

-------------------------------------------------------------------------------
-- helpers
-------------------------------------------------------------------------------

-- What the Edge Function needs to know about a match. The seed is only
-- included once the round has been started.
create function public.versus_snapshot(p_match uuid, p_seat int)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    -- Taken while the match row is locked, so a newer state has a higher `at`.
    'at', extract(epoch from clock_timestamp()) * 1000,
    'code', m.code,
    'mode', m.mode,
    'topic', m.topic,
    'status', m.status,
    'round', m.round,
    'seed', case when m.status = 'playing' then m.seed end,
    'startedMsAgo', extract(epoch from clock_timestamp() - m.starts_at) * 1000,
    'seat', p_seat,
    'players', (
      select jsonb_agg(jsonb_build_object(
        'seat', p.seat,
        'name', p.name,
        'guest', p.user_id is null,
        'ready', p.ready,
        'present', p.left_at is null and p.seen_at > now() - interval '20 seconds',
        'left', p.left_at is not null,
        'outcome', p.outcome,
        -- Scores stay hidden until both are in.
        'score', case when m.status = 'finished' then p.score end,
        'avgRtMs', case when m.status = 'finished' then p.avg_rt_ms end
      ) order by p.seat)
      from public.versus_players p
      where p.match_id = m.id
    )
  )
  from public.versus_matches m
  where m.id = p_match;
$$;

-- Lock a match, and end its round if both are in or time ran out. Closes
-- matches nobody has used for an hour.
create function public.versus_settle(p_match uuid)
returns public.versus_matches
language plpgsql
set search_path = ''
as $$
declare
  m public.versus_matches;
begin
  select * into m from public.versus_matches where id = p_match for update;
  if m.status = 'playing' and (
    now() > m.deadline_at
    or not exists (
      select 1 from public.versus_players p
      where p.match_id = m.id and p.outcome is null
    )
  ) then
    update public.versus_players
      set outcome = 'forfeit'
      where match_id = m.id and outcome is null;
    update public.versus_matches
      set status = 'finished', active_at = now()
      where id = m.id
      returning * into m;
  elsif m.status in ('lobby', 'finished') and m.active_at < now() - interval '1 hour' then
    update public.versus_matches set status = 'closed' where id = m.id returning * into m;
  end if;
  return m;
end;
$$;

-------------------------------------------------------------------------------
-- actions (called by the versus Edge Function)
-------------------------------------------------------------------------------

-- Count a join against an IP. False when it's over the hourly limit.
create function public.versus_attempt(p_ip_hash text, p_max int)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  delete from public.versus_attempts where at < now() - interval '1 hour';
  if (select count(*) from public.versus_attempts where ip_hash = p_ip_hash) >= p_max then
    return false;
  end if;
  insert into public.versus_attempts (ip_hash) values (p_ip_hash);
  return true;
end;
$$;

create function public.versus_create(
  p_user uuid, p_mode text, p_code text, p_token_hash text, p_max int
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
    values (v_match, 1, p_user, v_name, p_token_hash);
  return public.versus_snapshot(v_match, 1);
end;
$$;

-- Take seat 2. A signed-in friend plays under their username; a guest under
-- the nickname they typed (checked by the Edge Function).
create function public.versus_join(
  p_code text, p_user uuid, p_name text, p_token_hash text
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
    values (m.id, 2, p_user, v_name, p_token_hash);
  update public.versus_matches set active_at = now() where id = m.id;
  return public.versus_snapshot(m.id, 2);
end;
$$;

-- The player is still here; returns the match, or null for an unknown token.
create function public.versus_sync(p_token_hash text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_match uuid;
  v_seat int;
begin
  select match_id, seat into v_match, v_seat
    from public.versus_players where token_hash = p_token_hash;
  if not found then
    return null;
  end if;
  perform public.versus_settle(v_match);
  update public.versus_players set seen_at = now() where token_hash = p_token_hash;
  return public.versus_snapshot(v_match, v_seat);
end;
$$;

-- Ready for the first game or a rematch. When both are, the round starts:
-- both players get the same seed and the same start time.
create function public.versus_ready(
  p_token_hash text, p_round int, p_seed bigint, p_lead_ms int, p_run_ms int
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  me public.versus_players;
  m public.versus_matches;
begin
  select * into me from public.versus_players where token_hash = p_token_hash;
  if not found then
    return null;
  end if;
  m := public.versus_settle(me.match_id);
  if m.status in ('lobby', 'finished') and m.round = p_round then
    update public.versus_players
      set ready = true, seen_at = now()
      where token_hash = p_token_hash and left_at is null;
    if (
      select count(*) from public.versus_players
      where match_id = m.id and ready and left_at is null
    ) = 2 then
      update public.versus_players
        set ready = false, outcome = null, score = null, avg_rt_ms = null,
            answers = null, reject_reason = null
        where match_id = m.id;
      update public.versus_matches
        set status = 'playing', round = round + 1, seed = p_seed,
            starts_at = now() + p_lead_ms * interval '1 millisecond',
            deadline_at = now() + (p_lead_ms + p_run_ms) * interval '1 millisecond',
            active_at = now()
        where id = m.id;
    end if;
  end if;
  return public.versus_snapshot(m.id, me.seat);
end;
$$;

-- Record a player's checked result, once per round.
create function public.versus_finish(
  p_token_hash text, p_round int, p_outcome text,
  p_score int, p_avg_rt_ms int, p_answers jsonb, p_reason text
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  me public.versus_players;
  m public.versus_matches;
begin
  select * into me from public.versus_players where token_hash = p_token_hash;
  if not found then
    return null;
  end if;
  m := public.versus_settle(me.match_id);
  if m.status = 'playing' and m.round = p_round then
    update public.versus_players
      set outcome = p_outcome, score = p_score, avg_rt_ms = p_avg_rt_ms,
          answers = p_answers, reject_reason = p_reason, seen_at = now()
      where token_hash = p_token_hash and outcome is null;
    perform public.versus_settle(m.id);
  end if;
  return public.versus_snapshot(m.id, me.seat);
end;
$$;

-- Leave for good. In the lobby a friend frees their seat and a host closes
-- the match; during a game it's a forfeit.
create function public.versus_leave(p_token_hash text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  me public.versus_players;
  m public.versus_matches;
begin
  select * into me from public.versus_players where token_hash = p_token_hash;
  if not found then
    return;
  end if;
  m := public.versus_settle(me.match_id);
  if m.status = 'lobby' and me.seat = 2 then
    delete from public.versus_players where token_hash = p_token_hash;
    return;
  end if;
  update public.versus_players
    set left_at = now(), ready = false,
        outcome = case when m.status = 'playing' then coalesce(outcome, 'forfeit') else outcome end
    where token_hash = p_token_hash;
  if m.status = 'lobby' then
    update public.versus_matches set status = 'closed' where id = m.id;
  else
    perform public.versus_settle(m.id);
  end if;
end;
$$;

-- Only the Edge Function may call any of these.
revoke execute on function
  public.versus_snapshot(uuid, int),
  public.versus_settle(uuid),
  public.versus_attempt(text, int),
  public.versus_create(uuid, text, text, text, int),
  public.versus_join(text, uuid, text, text),
  public.versus_sync(text),
  public.versus_ready(text, int, bigint, int, int),
  public.versus_finish(text, int, text, int, int, jsonb, text),
  public.versus_leave(text)
from public, anon, authenticated;

grant execute on function
  public.versus_snapshot(uuid, int),
  public.versus_settle(uuid),
  public.versus_attempt(text, int),
  public.versus_create(uuid, text, text, text, int),
  public.versus_join(text, uuid, text, text),
  public.versus_sync(text),
  public.versus_ready(text, int, bigint, int, int),
  public.versus_finish(text, int, text, int, int, jsonb, text),
  public.versus_leave(text)
to service_role;
