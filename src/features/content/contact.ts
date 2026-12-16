import { DISCORD_PATH } from "../../seo/routes";

// The contact channels (must-not-change: the email and the two Discord tags). About's Contact rows render these; the first
// list under "## Contact" in src/content/about.md says the same for the static HTML (the noscript body).

export const CONTACT_EMAIL = "skyshardsdev@gmail.com";
export const DISCORD_TAGS = ["campionn", "xkapy"] as const;
export const GITHUB_ISSUES_URL = "https://github.com/Campionnn/SkyShards/issues";

/** Every link the rows offer: a link in the doc's list that isn't here is a channel the app would hide (warned in dev). */
export const CONTACT_HREFS: readonly string[] = [`mailto:${CONTACT_EMAIL}`, DISCORD_PATH, GITHUB_ISSUES_URL];
