/** Theme registry, shared by the public site (applies it) and admin (picker). Ids must match backend/schemas.py THEMES. */
export interface ThemeDef {
  id: string;
  name: string;
  reference: string;
  description: string;
  /** Extra Google Fonts stylesheet, loaded only when the theme is active. */
  fonts: string;
  /** [background, text, accent] for the admin preview swatch. */
  swatch: [string, string, string];
  dark: boolean;
  /** Kept so old saved sites still render, but not offered in the picker. */
  hidden?: boolean;
}

const gf = (families: string) => `https://fonts.googleapis.com/css2?${families}&display=swap`;

export const THEMES: ThemeDef[] = [
  { id: "jidou", name: "Jidou", reference: "jidou.in (Velvet Fox)", dark: true, hidden: true,
    description: "Editorial studio: framed page, giant watermark type, mono labels.",
    fonts: "", swatch: ["#080808", "#ffffff", "#6fcf8e"] },
  { id: "spotlight", name: "Spotlight", reference: "brittanychiang.com", dark: true,
    description: "Quiet warm charcoal, sand accent, cursor-following light, hover-lit project rows.",
    fonts: "", swatch: ["#121110", "#edeae4", "#d6b98c"] },
  { id: "midnight", name: "Midnight", reference: "linear.app", dark: true,
    description: "Near-black product-site polish: Inter, hairline borders, gradient-lit headings.",
    fonts: "", swatch: ["#08090a", "#f7f8f8", "#8a8f98"] },
  { id: "notes", name: "Notes", reference: "leerob.com", dark: true,
    description: "Single narrow column of warm serif text. Reads like a personal homepage.",
    fonts: gf("family=Newsreader:opsz,wght@6..72,400;6..72,600"), swatch: ["#1b1a19", "#f4f1eb", "#aaa59e"] },
  { id: "neobrutal", name: "Neo-brutal", reference: "gumroad.com", dark: false,
    description: "Hard 2px borders, offset shadows, ochre highlighter on headings.",
    fonts: gf("family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,800&family=IBM+Plex+Mono:wght@400;600"),
    swatch: ["#f4f4f0", "#111111", "#e9b949"] },
  { id: "bento", name: "Bento", reference: "bento.me / linktr.ee", dark: false,
    description: "Every section is a soft rounded card; sage and clay tiles on off-white.",
    fonts: gf("family=Plus+Jakarta+Sans:wght@500;600;700;800"), swatch: ["#f3f3f1", "#1e2330", "#3f6b34"] },
  { id: "raw", name: "Raw", reference: "brutalistwebsites.com", dark: false,
    description: "System monospace, default blue links, zero decoration. Content only.",
    fonts: "", swatch: ["#eeeeee", "#000000", "#0000ee"] },
];

export const themeById = (id: string) => THEMES.find((t) => t.id === id) ?? THEMES[0];

export function applyTheme(id: string) {
  const t = themeById(id);
  document.documentElement.dataset.theme = t.id;
  document.documentElement.style.colorScheme = t.dark ? "dark" : "light";
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) meta.content = t.swatch[0];
  if (t.fonts && !document.querySelector(`link[data-theme-fonts="${t.id}"]`)) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = t.fonts;
    link.dataset.themeFonts = t.id;
    document.head.appendChild(link);
  }
}
