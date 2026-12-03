"""Pydantic models: the single source of truth for what the API accepts.
Mirrors src/content/types.ts and src/resume/types.ts. extra="forbid" rejects typos and
anything an LLM invents outside the schema."""
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

S = lambda n=300: Field(default="", max_length=n)  # noqa: E731
L = lambda n=50: Field(default_factory=list, max_length=n)  # noqa: E731


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


# ── Portfolio content ─────────────────────────────────────────────────────────
class Link(Strict):
    label: str = S(60)
    href: str = S(500)


class Media(Strict):
    kind: Literal["video", "embed", "image"] = "video"
    src: str = S(1000)
    poster: str = S(1000)
    alt: str = S(200)


class Project(Strict):
    slug: str = Field(pattern=r"^[a-z0-9-]{1,60}$")
    title: str = S(120)
    tagline: str = S(200)
    stack: list[str] = L(20)
    highlights: list[str] = L(10)
    role: str = S(120)
    repo: str = S(500)
    live: str = S(500)
    media: Media = Field(default_factory=Media)
    featured: bool = True


class ArchiveItem(Strict):
    name: str = S(120)
    description: str = S(400)
    stack: list[str] = L(20)
    repo: str = S(500)


class Domain(Strict):
    title: str = S(120)
    summary: str = S(500)
    tags: list[str] = L(12)
    evidence: list[str] = L(12)


class Experience(Strict):
    company: str = S(120)
    role: str = S(120)
    type: str = S(60)
    location: str = S(120)
    start: str = S(40)
    end: str = S(40)
    highlights: list[str] = L(12)


class SkillGroup(Strict):
    label: str = S(60)
    items: list[str] = L(40)


class Education(Strict):
    school: str = S(160)
    location: str = S(120)
    degree: str = S(200)
    detail: str = S(120)
    end: str = S(40)


class Person(Strict):
    name: str = S(120)
    headline: str = S(160)
    focus: list[str] = L(6)
    summary: str = S(600)
    location: str = S(120)
    email: str = S(200)
    phone: str = S(40)
    showPhone: bool = False
    photo: str = S(1000)
    links: list[Link] = L(12)


class Hero(Strict):
    badge: str = S(120)
    watermark: list[str] = L(3)
    statusLine: str = S(120)
    tags: list[str] = L(6)
    strip: list[str] = L(8)


class Meta(Strict):
    siteTitle: str = S(160)
    brand: str = S(60)


class About(Strict):
    paragraphs: list[str] = L(6)


class PortfolioContent(Strict):
    meta: Meta
    person: Person
    hero: Hero
    domains: list[Domain] = L(12)
    experience: list[Experience] = L(20)
    projects: list[Project] = L(30)
    archive: list[ArchiveItem] = L(40)
    skills: list[SkillGroup] = L(12)
    education: list[Education] = L(6)
    about: About = Field(default_factory=About)


THEMES = ("jidou", "spotlight", "midnight", "notes", "neobrutal", "bento", "raw")


class SiteSettings(Strict):
    content: PortfolioContent
    theme: Literal[THEMES] = "jidou"  # type: ignore[valid-type]
    allowThemeSwitch: bool = False


# ── Resume ────────────────────────────────────────────────────────────────────
class ResumeLink(Strict):
    label: str = S(40)
    url: str = S(500)


class ResumeHeader(Strict):
    name: str = S(120)
    tagline: str = S(200)
    phone: str = S(40)
    email: str = S(200)
    location: str = S(120)
    links: list[ResumeLink] = L(6)


class ResumeEducation(Strict):
    school: str = S(160)
    location: str = S(120)
    degree: str = S(200)
    detail: str = S(120)
    start: str = S(40)
    end: str = S(40)


class ResumeExperience(Strict):
    company: str = S(120)
    role: str = S(120)
    location: str = S(120)
    start: str = S(40)
    end: str = S(40)
    bullets: list[str] = L(10)


class ResumeProject(Strict):
    name: str = S(160)
    stack: str = S(200)
    link: str = S(500)
    bullets: list[str] = L(8)


class ResumeSkills(Strict):
    label: str = S(60)
    items: list[str] = L(40)


Section = Literal["education", "experience", "projects", "skills"]


class Resume(Strict):
    header: ResumeHeader
    sectionOrder: list[Section] = Field(default_factory=lambda: ["education", "experience", "projects", "skills"], max_length=4)
    education: list[ResumeEducation] = L(6)
    experience: list[ResumeExperience] = L(12)
    projects: list[ResumeProject] = L(12)
    skills: list[ResumeSkills] = L(10)


class ResumeVersionIn(Strict):
    title: str = Field(min_length=1, max_length=160)
    company: str = S(160)
    jobDescription: str = S(20000)
    resume: Resume


# ── AI ────────────────────────────────────────────────────────────────────────
Provider = Literal["anthropic", "openai"]


class AISettingsIn(Strict):
    provider: Provider = "anthropic"
    model: str = Field(default="", max_length=100)
    apiKey: str = Field(default="", max_length=400)  # empty = keep the stored key
    clearKey: bool = False


class ChatTurn(Strict):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=20000)


class TailorIn(Strict):
    jobDescription: str = Field(min_length=20, max_length=20000)
    instructions: str = S(4000)
    draft: Resume | None = None       # refine this draft instead of starting from master
    history: list[ChatTurn] = L(20)  # earlier instructions/notes, so "make it shorter" has context
