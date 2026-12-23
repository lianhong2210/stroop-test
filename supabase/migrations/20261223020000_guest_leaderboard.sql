-- Guests on the leaderboard.
--
-- A guest is a Supabase anonymous user, created when someone who isn't signed
-- in starts their first run. They get a profile, runs and best scores exactly
-- like an account, so every check on ranked runs applies to them too.
--
-- Needs "Allow anonymous sign-ins" on in the dashboard (docs/backend-setup.md).

-------------------------------------------------------------------------------
-- random names: more of them
-------------------------------------------------------------------------------

-- Every guest takes a name now, so 5 digits (100,000 names) could run out,
-- which would block new sign-ups. 7 digits still fits the 16-character limit.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  attempt int := 0;
begin
  loop
    begin
      insert into public.profiles (id, username)
      values (new.id, 'Subject-' || lpad(floor(random() * 10000000)::int::text, 7, '0'));
      exit;
    exception when unique_violation then
      attempt := attempt + 1;
      if attempt >= 25 then
        raise;
      end if;
    end;
  end loop;
  return new;
end;
$$;

-------------------------------------------------------------------------------
-- claim_guest: a guest signs in, and their scores go with them
-------------------------------------------------------------------------------

-- Moves a guest's runs and best scores to an account, then deletes the guest,
-- so nobody is on the board twice. The name moves too if the guest chose one
-- and the account still has its random one. Returns false if there was nothing
-- to claim. The claim-guest Edge Function checks that the caller owns both.
create function public.claim_guest(p_guest uuid, p_user uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  guest_name text;
begin
  -- Locked, so two tabs can't claim the same guest at once.
  perform 1 from auth.users where id = p_guest and is_anonymous for update;
  if not found then
    return false;
  end if;
  if not exists (select 1 from auth.users where id = p_user and not is_anonymous) then
    return false;
  end if;
  -- Signing in is not a way around a ban, in either direction.
  if exists (select 1 from public.banned_players where user_id in (p_guest, p_user)) then
    return false;
  end if;

  select username into guest_name
    from public.profiles
    where id = p_guest and username_changed_at is not null;

  update public.runs set user_id = p_user where user_id = p_guest;

  -- Same rule as submit_best, but keeps when the score was achieved.
  insert into public.best_scores (user_id, mode, score, avg_rt_ms, run_id, achieved_at)
  select p_user, g.mode, g.score, g.avg_rt_ms, g.run_id, g.achieved_at
    from public.best_scores g
    where g.user_id = p_guest
  on conflict (user_id, mode) do update
    set score = excluded.score,
        avg_rt_ms = excluded.avg_rt_ms,
        run_id = excluded.run_id,
        achieved_at = excluded.achieved_at
    where excluded.score > public.best_scores.score
       or (excluded.score = public.best_scores.score
           and excluded.avg_rt_ms < public.best_scores.avg_rt_ms);

  -- Frees the guest's name; profile and old best scores go too (cascade).
  delete from auth.users where id = p_guest;

  if guest_name is not null then
    update public.profiles set username = guest_name
      where id = p_user and username_changed_at is null;
  end if;
  return true;
end;
$$;

revoke execute on function public.claim_guest(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_guest(uuid, uuid) to service_role;
