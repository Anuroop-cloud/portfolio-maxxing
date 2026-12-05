// Shape of the public site's content. Mirrors backend/schemas.py PortfolioContent (extra keys are rejected there).
export interface Link { label: string; href: string }
export interface Media { kind: "video" | "embed" | "image"; src: string; poster: string; alt: string }
export interface Signals { commits: number; stars: number; pushedAt: string; languages: string[]; syncedAt: string }
export interface Project {
  slug: string; title: string; tagline: string; stack: string[]; highlights: string[];
  role: string; repo: string; live: string; media: Media; featured: boolean;
  category: string; groups: string[]; hidden: boolean; evidence: Link[]; source: "manual" | "github" | "import"; signals: Signals;
}
export interface ArchiveItem { name: string; description: string; stack: string[]; repo: string }
export interface Domain { title: string; summary: string; tags: string[]; evidence: string[] }
export interface Experience {
  id?: string; company: string; role: string; type: string; location: string; start: string; end: string; highlights: string[];
}
export interface SkillGroup { label: string; items: string[] }
export interface Education { id?: string; school: string; location: string; degree: string; detail: string; end: string }

export interface PortfolioContent {
  meta: { siteTitle: string; brand: string };
  person: {
    name: string; headline: string; focus: string[]; summary: string; location: string;
    email: string; phone: string; showPhone: boolean; photo: string; links: Link[];
  };
  hero: { badge: string; watermark: string[]; statusLine: string; tags: string[]; strip: string[] };
  domains: Domain[];
  experience: Experience[];
  projects: Project[];
  archive: ArchiveItem[];
  skills: SkillGroup[];
  education: Education[];
  about: { paragraphs: string[] };
  categories: string[];
}

export interface SiteSettings { content: PortfolioContent; theme: string; allowThemeSwitch: boolean; published: boolean; showGitHub?: boolean }

/** Server-made snapshot of the owner's GitHub (never editable from the browser). */
export interface GitHubSnapshot {
  login: string; name: string; avatarUrl: string; url: string; bio: string; followers: number; publicRepos: number;
  since: string; stars: number; topLanguages: string[]; updatedAt?: string;
  contributions: { total: number; start: string; days: number[] } | null;
}
