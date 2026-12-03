// Mirrors backend/schemas.py Resume.
export interface ResumeLink { label: string; url: string }
export interface ResumeHeader { name: string; tagline: string; phone: string; email: string; location: string; links: ResumeLink[] }
export interface ResumeEducation { school: string; location: string; degree: string; detail: string; start: string; end: string }
export interface ResumeExperience { company: string; role: string; location: string; start: string; end: string; bullets: string[] }
export interface ResumeProject { name: string; stack: string; link: string; bullets: string[] }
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
