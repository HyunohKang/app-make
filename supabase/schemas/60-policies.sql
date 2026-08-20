-- Access control for public.profiles.
--
-- `config.toml` does not auto-expose new tables, so a table is unreachable
-- through the Data API until it is granted explicitly. Granting without RLS
-- would then expose every row, so the two always travel together.
alter table public.profiles enable row level security;

-- `anon` gets no policy and no grant. An unauthenticated caller holding the
-- publishable key can neither read nor change any profile.
--
-- `(select auth.uid())` rather than a bare `auth.uid()`: the subquery form is
-- evaluated once per statement instead of once per row.
create policy profiles_select_own on public.profiles
  for select
  to authenticated
  using ((select auth.uid()) = id);

-- `using` decides which rows the user may update; `with check` decides what the
-- row may look like afterwards. Both are required — with `using` alone a user
-- could take a row they own and hand it to another user's id.
create policy profiles_update_own on public.profiles
  for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- No insert or delete policy. RLS denies what no policy allows, so profile
-- creation stays with the trigger and deletion follows the user through
-- `on delete cascade`.

-- Default privileges in this database already hand every new table in `public`
-- to anon, authenticated, and service_role — including TRUNCATE, which RLS does
-- not restrain. Revoke first so the grants below are the table's whole access
-- surface rather than an addition to whatever the defaults happened to give.
revoke all on table public.profiles from anon, authenticated, service_role;

-- Column-scoped update: `id` and `created_at` are identity and history, so a
-- user may not rewrite them even on their own row. `with check` above already
-- guards `id`; this also covers `created_at`, which a policy cannot express.
-- `updated_at` is the database's to set, through the trigger.
-- `username_changed_at` and `username_locked_until` are missing from the update
-- grant on purpose. They are the record of the rule, so a client that could write
-- them could clear its own lock and rename as often as it liked. The trigger sets
-- both, and it runs as owner.
grant select on table public.profiles to authenticated;
grant update (avatar_chosen_by_user, avatar_path, avatar_url, display_name, username)
  on table public.profiles to authenticated;

-- The backend role bypasses RLS and is reached only with the secret key.
grant all on table public.profiles to service_role;

-- Access control for public.retired_usernames.
--
-- RLS with no policy at all for `anon` and `authenticated`: this table answers
-- "which ids are about to come free", which is a queue to camp on rather than
-- anything a person needs. The trigger writes it and the availability functions
-- read it, both as owner, so no client role needs to reach it directly.
alter table public.retired_usernames enable row level security;

revoke all on table public.retired_usernames from anon, authenticated, service_role;

grant all on table public.retired_usernames to service_role;

-- Access control for public.sleep_participants.
--
-- One account's participants are invisible to every other account. There is
-- no shared or admin view in this scope, so `authenticated` gets exactly the
-- three operations the app uses and nothing scoped to another owner_id.
alter table public.sleep_participants enable row level security;

revoke all on table public.sleep_participants from anon, authenticated, service_role;

create policy sleep_participants_select_own on public.sleep_participants
  for select
  to authenticated
  using ((select auth.uid()) = owner_id);

create policy sleep_participants_insert_own on public.sleep_participants
  for insert
  to authenticated
  with check ((select auth.uid()) = owner_id);

create policy sleep_participants_delete_own on public.sleep_participants
  for delete
  to authenticated
  using ((select auth.uid()) = owner_id);

-- No update policy: this scope has no participant-editing feature. Add one
-- only alongside an actual edit screen.
grant select, insert, delete on table public.sleep_participants to authenticated;
grant all on table public.sleep_participants to service_role;

-- Access control for public.sleep_sessions.
--
-- A session has no owner_id of its own; ownership is always "whoever owns the
-- participant this session belongs to", checked by joining back to
-- sleep_participants. That keeps ownership in one place rather than letting a
-- session's owner_id drift from its participant's.
alter table public.sleep_sessions enable row level security;

revoke all on table public.sleep_sessions from anon, authenticated, service_role;

create policy sleep_sessions_select_own on public.sleep_sessions
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.sleep_participants
      where public.sleep_participants.id = sleep_sessions.participant_id
        and public.sleep_participants.owner_id = (select auth.uid())
    )
  );

-- `apps/api` inserts a session using the caller's own session-scoped Supabase
-- client (see the AI server boundary decision for the same pattern), never
-- `supabaseAdmin`, so this policy is what actually allows the insert.
create policy sleep_sessions_insert_own on public.sleep_sessions
  for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.sleep_participants
      where public.sleep_participants.id = sleep_sessions.participant_id
        and public.sleep_participants.owner_id = (select auth.uid())
    )
  );

create policy sleep_sessions_delete_own on public.sleep_sessions
  for delete
  to authenticated
  using (
    exists (
      select 1
      from public.sleep_participants
      where public.sleep_participants.id = sleep_sessions.participant_id
        and public.sleep_participants.owner_id = (select auth.uid())
    )
  );

-- No update policy: a session is written once, already finished (see
-- sleep_sessions_status_matches_payload). Nothing in this scope revises one
-- after insert.
grant select, insert, delete on table public.sleep_sessions to authenticated;
grant all on table public.sleep_sessions to service_role;
