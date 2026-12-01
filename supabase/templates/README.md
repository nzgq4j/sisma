# Auth email templates

sisma-branded templates for Supabase Auth: light lilac background, white card with the magnitude colour strip, the
sisma logo (loaded from `https://sisma.io/icons/icon-192.png`) and a violet button. Table layout with inline styles so
they render in Gmail, Outlook and Apple Mail. Same approach as the polar lights app's templates.

**Languages:** every template and subject holds all 10 app languages (English, Spanish, Japanese, Indonesian,
Turkish, Italian, Portuguese, Chinese, French, German) and picks one with Go-template conditionals on the user's
saved language (`{{ .Data.locale }}`, user metadata the app sets at sign-up and when the language changes).
Anyone without a saved language gets English.

Edit `build.py` and run `python3 supabase/templates/build.py` to regenerate. Then, for each row, paste the `.html`
file into **Supabase → Authentication → Emails** as the message body and the matching `subjects/*.txt` line as the
**Subject**, and **Save changes**. Security notifications are only sent for the notices switched on under
Authentication → Emails → Security.

| Dashboard template | Body | Subject (paste the whole line) | English subject |
| --- | --- | --- | --- |
| Confirm sign up | `confirmation.html` | `subjects/confirmation.txt` | Confirm your sisma account |
| Reset password | `recovery.html` | `subjects/recovery.txt` | Reset your sisma password |
| Magic link | `magic_link.html` | `subjects/magic_link.txt` | Your sisma sign-in link |
| Change email address | `email_change.html` | `subjects/email_change.txt` | Confirm your new email address |
| Password changed (security) | `password_changed.html` | `subjects/password_changed.txt` | Your sisma password was changed |
| Email address changed (security) | `email_changed.html` | `subjects/email_changed.txt` | Your sisma email address was changed |

Variables used: `{{ .ConfirmationURL }}` (one-time links), `{{ .TokenHash }}` and `{{ .Data.upgrade }}` (Confirm sign
up), `{{ .Email }}`, `{{ .NewEmail }}` (change email), `{{ .OldEmail }}` (email changed), `{{ .Data.locale }}`.

**Reset password** works the same way: `https://sisma.io/app/me?token_hash={{ .TokenHash }}&type=recovery`; the page
verifies it and opens Set a new password.

**Confirm sign up links to sisma.io, not Supabase:** `https://sisma.io/app/me?token_hash={{ .TokenHash }}&type=email`
(plus `&upgrade=…` when a plan was chosen before signing up). Supabase's `{{ .ConfirmationURL }}` starts at
supabase.co, so Android opened it in the browser; a sisma.io/app link is an App Link, so the phone opens it in the app
(and a computer in the browser). The page finishes it with `verifyOtp` (`lib/oauth.ts`, `finishOAuthReturn`). Deploy the
app code before pasting this template: until then the link would land on a page that doesn't read it. Security notices link to https://sisma.io/app/me and end
with what to do if the change wasn't the account owner.

The non-English text was translated without native-speaker review; have it checked before launch.
