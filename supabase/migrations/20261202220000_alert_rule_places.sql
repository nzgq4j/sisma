-- Alert rules can watch some of the saved places instead of all of them. alert_rules.places lists the chosen places:
-- saved_locations ids (as text) and '@device' for My location (public.device_locations). Empty = all places.
alter table public.alert_rules add column if not exists places text[] not null default '{}';
alter table public.alert_rules drop constraint if exists alert_rules_places_max;
alter table public.alert_rules add constraint alert_rules_places_max check (cardinality(places) <= 12);

-- Each place now carries its id ('@device' for My location), so the alert job can keep a rule's chosen places.
create or replace function public.alert_places(p_user uuid)
 returns jsonb
 language sql
 stable
 set search_path to ''
as $function$
  select jsonb_agg(x) from (
    select jsonb_build_object('id', l.id::text, 'name', l.name, 'lat', l.lat, 'lon', l.lon) x from public.saved_locations l where l.user_id = p_user
    union all
    select jsonb_build_object('id', '@device', 'name', '@device', 'lat', d.lat, 'lon', d.lon) from public.device_locations d
     where d.user_id = p_user and d.updated_at > now() - interval '30 days'
  ) s;
$function$;

create or replace function public.alert_rule_recipients()
 returns table(user_id uuid, rules jsonb, locations jsonb, devices jsonb)
 language sql
 stable security definer
 set search_path to ''
as $function$
  select a.user_id,
    (select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'min_magnitude', r.min_magnitude, 'near_places', r.near_places,
       'places', r.places, 'radius_km', r.radius_km, 'countries', r.countries, 'regions', r.regions, 'quiet', r.quiet, 'quiet_from', r.quiet_from,
       'quiet_to', r.quiet_to, 'quiet_tz', r.quiet_tz, 'quiet_major', r.quiet_major) order by r.position, r.created_at)
     from public.alert_rules r where r.user_id = a.user_id and r.enabled),
    public.alert_places(a.user_id),
    (select jsonb_agg(jsonb_build_object('id', t.id, 'kind', t.kind, 'token', t.token, 'locale', t.locale, 'units', t.units)) from public.push_tokens t where t.user_id = a.user_id)
  from public.alert_settings a
  join public.profiles p on p.id = a.user_id
  where a.enabled and public.effective_plan(p) = 'plus'
    and exists (select 1 from public.alert_rules r where r.user_id = a.user_id and r.enabled)
    and exists (select 1 from public.push_tokens t where t.user_id = a.user_id);
$function$;

-- Unchanged access: only the alert job (service role) calls these.
revoke execute on function public.alert_places(uuid) from public, anon, authenticated;
grant execute on function public.alert_places(uuid) to service_role;
revoke execute on function public.alert_rule_recipients() from public, anon, authenticated;
grant execute on function public.alert_rule_recipients() to service_role;
