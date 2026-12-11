-- Apply once in Supabase SQL Editor AFTER schema.sql and admin-console.sql.
-- Review existing admin accounts before applying; never accept client-supplied roles.
begin;
drop policy if exists profiles_self_insert on public.profiles;
create policy profiles_self_insert on public.profiles for insert to authenticated
  with check (auth.uid()=id and role='learner' and account_status='active'
    and session_revoked_at is null and lower(email)=lower(auth.jwt()->>'email'));
revoke insert,update,delete on public.profiles from authenticated;
grant insert(id,name,email,username,consent_at,privacy_version,role) on public.profiles to authenticated;
grant update(name,username,leaderboard_opt_in,xp,streak,last_active_date,updated_at) on public.profiles to authenticated;
-- Admin mutations remain available through the existing checked SECURITY DEFINER RPCs.
create or replace function private.is_admin()
returns boolean language sql stable security definer set search_path=''
as $$
  select exists(
    select 1 from public.profiles p
    join auth.sessions s on s.user_id=p.id
      and s.id::text=(auth.jwt()->>'session_id')
    where p.id=auth.uid() and p.role='admin' and p.account_status='active'
      and (p.session_revoked_at is null or s.created_at>p.session_revoked_at)
  )
$$;
revoke all on function private.is_admin() from public,anon;
grant execute on function private.is_admin() to authenticated;
-- Do not expose account email addresses through a public username lookup.
revoke execute on function public.resolve_login_email(text) from public,anon,authenticated;
commit;
