// Mirrors backend/schemas.py Resume. `ref`/`own`: see backend/links.py (linked entries, fields edited here).
export interface ResumeLink { label: string; url: string }
export interface ResumeHeader { name: string; tagline: string; phone: string; email: string; location: string; links: ResumeLink[]; own?: string[] }
export interface ResumeEducation { school: string; location: string; degree: string; detail: string; start: string; end: string; ref?: string; own?: string[] }
export interface ResumeExperience { company: string; role: string; location: string; start: string; end: string; bullets: string[]; ref?: string; own?: string[] }
export interface ResumeProject { name: string; stack: string; link: string; bullets: string[]; ref?: string; own?: string[] }
export interface ResumeSkills { label: string; items: string[] }
export type SectionId = "education" | "experience" | "projects" | "skills";
export interface Resume {
  header: ResumeHeader;
  sectionOrder: SectionId[];
  education: ResumeEducation[];
  experience: ResumeExperience[];
  projects: ResumeProject[];
  skills: ResumeSkills[];
}
