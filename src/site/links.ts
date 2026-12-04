/** Where the public site's internal links point. Set once by the page before it renders
 *  (/u/:username → /u/:username/resume; owner preview → /app/resume). */
const state = { resume: "/resume", home: "/" };
export const siteLinks = () => state;
export function setSiteLinks(next: Partial<typeof state>) { Object.assign(state, next); }
