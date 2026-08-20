-- One profile row per Supabase user. `auth.users` stays the source of identity;
-- this table holds only the values a user may edit about themselves, so provider
-- data (email, provider name, avatar) is never duplicated here.
-- These two columns are the only ones a client may write, so they are the only
-- place a client can put anything it likes. `text` alone accepts a name made of
-- spaces, a name the size of a file, and an `avatar_url` carrying a `javascript:`
-- or `data:` payload. RLS decides *whose* row may change; these decide what may
-- go in it, and nothing else in the app does.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  username text unique,
  avatar_url text,
  -- The object in the `avatars` bucket holding a picture this person uploaded.
  -- A path rather than a URL: the same row is read from a simulator, a device and
  -- production, and each reaches storage on a different host. Storing
  -- `http://127.0.0.1:54321/...` would pin the row to whichever machine wrote it.
  avatar_path text,
  -- True once the person picked or deleted their own picture. `fillEmptyProfileValues`
  -- offers a provider picture only while this is false, which is what keeps a
  -- deleted photo deleted: without it, `avatar_url` is null again and the next
  -- sign-in would helpfully put the provider's picture straight back.
  avatar_chosen_by_user boolean not null default false,
  -- Set before account deletion starts. Avatar Storage policies lock this row
  -- while checking the value, which lets the delete path wait for older writes
  -- and refuse every new write before it begins removing objects.
  account_deletion_started_at timestamptz,
  -- Both are written by the username trigger, never by a client. `username_changed_at`
  -- is history; `username_locked_until` is the answer the edit screen shows, so the
  -- server decides the instant and the screen only formats it in the local date.
  username_changed_at timestamptz,
  username_locked_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_display_name_usable check (
    display_name is null
    or length(btrim(display_name)) between 1 and 30
  ),
  -- The pattern accepts lowercase only, so it is also what makes the UNIQUE
  -- above case-insensitive: two ids that differ only in case cannot both be
  -- stored, because the uppercase one cannot be stored at all. A direct write
  -- that skipped the app's normalization is rejected rather than quietly
  -- rewritten, so what the client sent and what the row holds never diverge.
  constraint profiles_username_usable check (
    username is null
    or username ~ '^[a-z0-9_]{3,20}$'
  ),
  constraint profiles_username_not_reserved check (
    username is null
    or not public.is_reserved_username(username)
  ),
  constraint profiles_avatar_url_usable check (
    avatar_url is null
    or (length(avatar_url) <= 2048 and avatar_url like 'https://%')
  ),
  -- The owner's id is the first path segment, which is the same shape the storage
  -- policies below match on. Writing it here as well means a row cannot claim a
  -- file it does not own even if it reached the table some other way.
  constraint profiles_avatar_path_owned check (
    avatar_path is null
    or (length(avatar_path) <= 512 and avatar_path like id::text || '/%')
  )
);

comment on table public.profiles is
  'User-editable profile, one row per auth.users row. Created by trigger, never by clients.';

comment on column public.profiles.display_name is
  'Name shown in the app. Providers only fill this while it is null.';

comment on column public.profiles.username is
  'Public account id, lowercase only. Null until the person finishes onboarding.';

comment on column public.profiles.avatar_url is
  'Provider-supplied image. Providers only fill this while it is null and the person has not chosen their own.';

comment on column public.profiles.avatar_path is
  'Object path in the avatars bucket for a picture this person uploaded. Beats avatar_url when set.';

comment on column public.profiles.avatar_chosen_by_user is
  'True once the person picked or deleted a picture. Blocks providers from filling avatar_url again.';

comment on column public.profiles.account_deletion_started_at is
  'Write fence set before account deletion removes avatar objects. Clients cannot change it.';

comment on column public.profiles.username_changed_at is
  'When the account id last changed. Null while the person still holds the id they chose at onboarding.';

comment on column public.profiles.username_locked_until is
  'When the account id may change again. Written by the trigger, so the server owns the instant.';

-- Account ids their previous owner gave up, kept out of reach for a while.
--
-- Without this, someone who renames frees their old id immediately and the next
-- account to take it inherits every mention, screenshot and memory of the person
-- who left it behind.
--
-- No RLS policy and no grant: `authenticated` never reads or writes this table.
-- The trigger fills it and the availability functions read it, both as owner. A
-- client that could select here would have a list of ids to sit and wait for.
create table public.retired_usernames (
  username text primary key,
  -- The account that gave the id up. `on delete cascade` releases it when the
  -- account is gone: nobody is left to be confused with.
  retired_by uuid not null references public.profiles (id) on delete cascade,
  retired_at timestamptz not null default now(),
  -- When anybody else may take it. Stored rather than derived so a change to the
  -- protection period does not silently move ids that are already retired.
  protected_until timestamptz not null,
  constraint retired_usernames_username_usable check (
    username ~ '^[a-z0-9_]{3,20}$'
  )
);

comment on table public.retired_usernames is
  'Account ids released by a rename, held back from other accounts until protected_until.';

-- Every lookup here asks "is this id still protected", never "which ids did this
-- account hold", so the index follows the question rather than the owner.
create index retired_usernames_protected_until_idx
  on public.retired_usernames (protected_until);

-- A research participant one signed-in account tracks for PPG sleep-stage
-- analysis. One account owns many participants; this scope has no sharing
-- between accounts, so there is no separate membership table.
--
-- `label` is free text, the name or id the researcher already uses in their
-- own records. It identifies nothing on its own and is never checked against
-- a real person's identity.
create table public.sleep_participants (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  label text not null,
  created_at timestamptz not null default now(),
  constraint sleep_participants_label_usable check (
    length(btrim(label)) between 1 and 60
  )
);

comment on table public.sleep_participants is
  'A research participant one signed-in account tracks. Owner-scoped, not shared between accounts.';

comment on column public.sleep_participants.label is
  'Free-text name or id the researcher already uses for this participant.';

create index sleep_participants_owner_id_idx on public.sleep_participants (owner_id);

-- One uploaded PPG research file (EDF), scoped through the participant it
-- belongs to.
--
-- The raw file is not kept. `apps/api` parses and classifies it in one request
-- and this row holds only the epoch-level result, so a row is only ever
-- inserted once that work has already finished. `predicted_stages` and
-- `actual_stages` are same-length arrays of 'wake' | 'sleep', one entry per
-- `epoch_seconds`-long epoch, aligned by index so a client can zip them
-- without a join. An `actual_stages` entry is null where the file's own label
-- for that epoch could not be mapped to wake or sleep; those epochs are left
-- out of `agreement_ratio`.
create table public.sleep_sessions (
  id uuid primary key default gen_random_uuid(),
  participant_id uuid not null references public.sleep_participants (id) on delete cascade,
  source_filename text not null,
  status text not null,
  epoch_seconds integer not null default 30,
  predicted_stages jsonb,
  actual_stages jsonb,
  agreement_ratio numeric,
  error_reason text,
  created_at timestamptz not null default now(),
  constraint sleep_sessions_status_valid check (status in ('completed', 'failed')),
  constraint sleep_sessions_epoch_seconds_positive check (epoch_seconds > 0),
  constraint sleep_sessions_agreement_ratio_range check (
    agreement_ratio is null or agreement_ratio between 0 and 1
  ),
  -- A completed session carries its results and no error; a failed one carries
  -- an error and no results. Nothing is inserted mid-way, so no third shape
  -- exists to allow for.
  constraint sleep_sessions_status_matches_payload check (
    (
      status = 'completed'
      and predicted_stages is not null
      and actual_stages is not null
      and error_reason is null
    )
    or (
      status = 'failed'
      and error_reason is not null
      and predicted_stages is null
      and actual_stages is null
    )
  )
);

comment on table public.sleep_sessions is
  'One parsed and classified PPG file (EDF) for a participant. The raw file itself is not retained.';

comment on column public.sleep_sessions.source_filename is
  'Original file name the researcher picked, kept for display only.';

comment on column public.sleep_sessions.status is
  'completed or failed. Rows are inserted only after processing finishes, so no in-progress state exists here.';

comment on column public.sleep_sessions.predicted_stages is
  'wake|sleep per epoch, from the server-side classifier. Present only when status is completed.';

comment on column public.sleep_sessions.actual_stages is
  'wake|sleep|null per epoch, mapped from the file''s own PSG labels. Present only when status is completed.';

comment on column public.sleep_sessions.agreement_ratio is
  'Share of scored (non-null) epochs where predicted_stages matches actual_stages, 0 to 1.';

comment on column public.sleep_sessions.error_reason is
  'Why processing failed (e.g. missing PPG or label channel). Present only when status is failed.';

create index sleep_sessions_participant_id_idx on public.sleep_sessions (participant_id);
