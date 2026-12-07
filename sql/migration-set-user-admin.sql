-- Tombol "Jadikan admin" di panel admin: hanya admin yang bisa mengangkat/menurunkan admin.
create or replace function public.set_user_admin(p_user_id uuid, p_is_admin boolean)
returns public.profiles
language plpgsql security definer set search_path = public
as $$
declare updated_profile public.profiles;
begin
  if not public.is_admin_user() then
    raise exception 'Hanya admin yang dapat mengatur admin';
  end if;
  if p_user_id = auth.uid() and coalesce(p_is_admin, false) = false then
    raise exception 'Tidak dapat menurunkan hak admin diri sendiri';
  end if;
  update public.profiles
  set is_admin = coalesce(p_is_admin, false),
      approval_status = case when coalesce(p_is_admin, false) then 'approved' else approval_status end,
      approved_at = case when coalesce(p_is_admin, false) then coalesce(approved_at, now()) else approved_at end
  where id = p_user_id
  returning * into updated_profile;
  if not found then raise exception 'User tidak ditemukan'; end if;
  return updated_profile;
end;
$$;

revoke execute on function public.set_user_admin(uuid, boolean) from public;
grant execute on function public.set_user_admin(uuid, boolean) to authenticated;
