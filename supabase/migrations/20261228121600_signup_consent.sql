begin;

create table public.signup_consents (
  user_id uuid primary key references auth.users(id) on delete cascade,
  accepted_at timestamptz not null default clock_timestamp(),
  terms_version text not null,
  privacy_policy_version text not null
);

alter table public.signup_consents enable row level security;
revoke all on public.signup_consents from public, anon, authenticated;

-- Only the initial account insert consumes the signup declaration. Later
-- changes to user-editable metadata cannot create or change a receipt.
create schema sketchspark_internal;
revoke all on schema sketchspark_internal from public, anon, authenticated;

create function sketchspark_internal.record_signup_consent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  terms constant text := '2026-12-28';
  privacy constant text := '2026-12-28';
  declaration jsonb := new.raw_user_meta_data -> 'signup_consent';
begin
  if declaration is distinct from jsonb_build_object(
    'accepted', true, 'terms_version', terms, 'privacy_policy_version', privacy
  ) then
    raise exception 'Acceptance of the current terms and privacy policy is required';
  end if;

  insert into public.signup_consents (user_id, terms_version, privacy_policy_version)
    values (new.id, terms, privacy);
  return new;
end;
$$;

revoke all on function sketchspark_internal.record_signup_consent() from public, anon, authenticated;
create trigger record_signup_consent
  after insert on auth.users
  for each row execute function sketchspark_internal.record_signup_consent();

commit;
