// Which Supabase project sync uses (see docs/sync-setup.md).
// Both values are meant to be public: Row Level Security in supabase/setup.sql is what keeps each
// account's data private. Never put the service_role or secret key here.
export const SUPABASE_URL = 'https://lakxeftzlpvydzulxrbi.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_LEdkCU7O5RdatxRtT44I_Q_1rWHPL9r';

// "Are you a person?" check for sign-up, sign-in and password reset (optional; see docs/sync-setup.md).
// Leave siteKey empty and the app asks for nothing. To use one: set provider to 'turnstile' (Cloudflare) or
// 'hcaptcha', paste its SITE key here, and turn on Captcha protection in Supabase with the matching SECRET key.
// Not yet: Cloudflare's box gives no answer in our locked-down frame, so a key here would stop every sign-in (docs/backlog.md item 17).
// The site key is public by design; the secret key goes only in Supabase, never here.
export const CAPTCHA = { provider: 'turnstile', siteKey: '' };

// Where people can reach the app's developer (used by privacy.html, terms.html and Settings → About).
// contactEmail: the Study Sprint email address (the same text is in privacy.html and terms.html). If it is empty,
// the pages say "Contact: open an issue on GitHub" and link to projectUrl instead.
export const SITE = { contactEmail: 'studysprint.ca@gmail.com', projectUrl: 'https://github.com/aayan277/study-sprint' };
