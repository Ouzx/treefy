/**
 * The secrets production does not declare in `cloudflare.config.ts`, typed by hand: cf refuses a
 * deploy while a declared secret is unset, which optional ones often are. Put them with
 * `cf workers secrets update <NAME> --type secret_text`; locally they come from `.dev.vars`
 * (listed in `.dev.vars.example`).
 */
declare namespace Cloudflare {
  interface Env {
    ANALYTICS_API_TOKEN: string;
    GITHUB_CLIENT_ID: string;
    GITHUB_CLIENT_SECRET: string;
    RESEND_API_KEY: string;
    TURNSTILE_SECRET_KEY: string;
  }
}
