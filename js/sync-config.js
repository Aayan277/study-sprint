// Which Supabase project sync uses (see docs/sync-setup.md).
// Both values are meant to be public: Row Level Security in supabase/setup.sql is what keeps each
// account's data private. Never put the service_role or secret key here.
export const SUPABASE_URL = 'https://lakxeftzlpvydzulxrbi.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_LEdkCU7O5RdatxRtT44I_Q_1rWHPL9r';

// "Are you a person?" check for sign-up, sign-in and password reset (optional; see docs/sync-setup.md).
// Leave siteKey empty and the app asks for nothing. To use one: set provider to 'turnstile' (Cloudflare) or
// 'hcaptcha', paste its SITE key here, and turn on Captcha protection in Supabase with the matching SECRET key.
// The site key is public by design; the secret key goes only in Supabase, never here.
// frame: the page the box runs in (js/captcha-frame.html). It has its own web address, because Cloudflare's box needs an address to work
// and must not share the app's, where people's cards and sign-in are. Empty: the copy next to the app, fully locked down (the tests use it).
export const CAPTCHA = { provider: 'turnstile', siteKey: '0x4AAAAAAHB9fHw1bwD1zvvU', frame: 'https://check.studysprint.ca/js/captcha-frame.html' };

// Where people can reach the app's developer (used by privacy.html, terms.html and Settings → About).
// contactEmail: the Study Sprint email address (the same text is in privacy.html and terms.html). If it is empty,
// the pages say "Contact: open an issue on GitHub" and link to projectUrl instead.
export const SITE = { contactEmail: 'studysprint.ca@gmail.com', projectUrl: 'https://github.com/aayan277/study-sprint' };
