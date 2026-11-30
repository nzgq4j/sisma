-- iOS app push alerts: APNs device tokens (app/src/lib/alerts/apns.ts) alongside FCM (Android) and Web Push.
alter table public.push_tokens drop constraint push_tokens_kind_check;
alter table public.push_tokens add constraint push_tokens_kind_check check (kind in ('fcm', 'apns', 'webpush'));
