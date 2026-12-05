"""Pydantic models: the single source of truth for what the API accepts.
Mirrors src/content/types.ts and src/resume/types.ts. extra="forbid" rejects typos and
anything an LLM invents outside the schema."""
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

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


class Signals(Strict):
    """Evidence numbers pulled from GitHub. Shown as proof; used by the agent to rank work."""
    commits: int = Field(default=0, ge=0, le=1_000_000)
    stars: int = Field(default=0, ge=0, le=10_000_000)
    pushedAt: str = S(40)
    languages: list[str] = L(20)
    syncedAt: str = S(40)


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
    category: str = S(60)                 # legacy single group; kept in sync with groups[0]
    groups: list[Annotated[str, Field(max_length=60)]] = Field(default_factory=list, max_length=10)
    hidden: bool = False                  # kept off the public page; still usable on resumes
    evidence: list[Link] = L(10)          # commits, PRs, demo — what a recruiter clicks to verify
    source: Literal["manual", "github", "import"] = "manual"
    signals: Signals = Field(default_factory=Signals)

    @model_validator(mode="after")
    def _sync_groups(self):
        """A project can sit in several groups (the board's Master column shows all of them).
        Older data only has `category`; it becomes the first group."""
        groups = [g.strip() for g in self.groups if g.strip()]
        if not groups and self.category.strip():
            groups = [self.category.strip()]
        self.groups = list(dict.fromkeys(groups))
        self.category = self.groups[0] if self.groups else ""
        return self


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
    id: str = S(24)                       # stable id so resumes can link to this entry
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
    id: str = S(24)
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
    categories: list[str] = L(20)


# "jidou" stays valid for old documents but isn't offered to users any more.
THEMES = ("notes", "neobrutal", "bento", "spotlight", "midnight", "raw", "jidou")


class SiteSettings(Strict):
    content: PortfolioContent
    theme: Literal[THEMES] = "notes"  # type: ignore[valid-type]
    allowThemeSwitch: bool = False
    published: bool = False
    showGitHub: bool = True   # the GitHub strip (stats + contribution graph) on the public page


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
    ref: str = S(80)                      # what this entry follows; see backend/links.py
    own: list[Annotated[str, Field(max_length=20)]] = Field(default_factory=list, max_length=10)  # fields edited here


class ResumeEducation(Strict):
    school: str = S(160)
    location: str = S(120)
    degree: str = S(200)
    detail: str = S(120)
    start: str = S(40)
    end: str = S(40)
    ref: str = S(80)                      # what this entry follows; see backend/links.py
    own: list[Annotated[str, Field(max_length=20)]] = Field(default_factory=list, max_length=10)  # fields edited here


class ResumeExperience(Strict):
    company: str = S(120)
    role: str = S(120)
    location: str = S(120)
    start: str = S(40)
    end: str = S(40)
    bullets: list[str] = L(10)
    ref: str = S(80)                      # what this entry follows; see backend/links.py
    own: list[Annotated[str, Field(max_length=20)]] = Field(default_factory=list, max_length=10)  # fields edited here


class ResumeProject(Strict):
    name: str = S(160)
    stack: str = S(200)
    link: str = S(500)
    bullets: list[str] = L(8)
    ref: str = S(80)                      # what this entry follows; see backend/links.py
    own: list[Annotated[str, Field(max_length=20)]] = Field(default_factory=list, max_length=10)  # fields edited here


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
    role: str = Field(default="", max_length=40)   # a backend.fit.ROLES id; "" for one-off tailored versions
    resume: Resume


class RoleResumeIn(Strict):
    title: str = Field(min_length=1, max_length=160)
    role: str = Field(max_length=40)
    jobDescription: str = S(20000)


class ResumeCheckIn(Strict):
    resume: Resume
    role: str = Field(default="", max_length=40)
    jobDescription: str = S(20000)
    pages: int = Field(default=0, ge=0, le=20)


class AssistIn(Strict):
    text: str = Field(min_length=1, max_length=4000)
    instruction: str = Field(min_length=1, max_length=500)
    context: str = S(4000)


class MasterProjectIn(Strict):
    slug: str = Field(min_length=1, max_length=80)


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


# ── Accounts ──────────────────────────────────────────────────────────────────
USERNAME_RE = r"^[a-z0-9]+(?:-[a-z0-9]+)*$"  # plus length 3–30: no leading/trailing/double hyphen
EMAIL_RE = r"^[^@\s]{1,64}@[^@\s]{1,190}\.[A-Za-z]{2,24}$"


# Passwords follow NIST SP 800-63B: length matters, composition rules don't. 8+ characters,
# no "must contain a symbol" rules, but the most common passwords are refused outright.
PASSWORD_MIN = 8
COMMON_PASSWORDS = frozenset("""
password password1 password12 password123 passw0rd p@ssw0rd p@ssword 12345678 123456789 1234567890
12341234 11111111 00000000 88888888 87654321 qwertyui qwertyuiop qwerty123 qwerty12 1q2w3e4r
1q2w3e4r5t q1w2e3r4 asdfghjk asdfasdf zxcvbnm1 abcd1234 abc12345 abcdefgh iloveyou iloveyou1
sunshine princess football baseball superman starwars trustno1 whatever welcome1 welcome123
letmein1 letmein123 monkey123 dragon123 master123 admin123 administrator changeme changeme1
computer internet security michael1 jennifer charlie1 shadow123 freedom1 passport aa123456
a1b2c3d4 qazwsxedc 1qaz2wsx zaq12wsx google123 india123 indian123 krishna1 proofolio
""".split())


def _check_password(v: str) -> str:
    if len(v) < PASSWORD_MIN:
        raise ValueError(f"Use at least {PASSWORD_MIN} characters.")
    if v.lower() in COMMON_PASSWORDS or len(set(v)) <= 2:
        raise ValueError("That password is too common. Try a short phrase, like three random words.")
    return v


class SignupIn(Strict):
    email: str = Field(pattern=EMAIL_RE, max_length=254)
    password: str = Field(max_length=200)
    username: str = Field(pattern=USERNAME_RE, min_length=3, max_length=30)
    name: str = S(120)

    @field_validator("password")
    @classmethod
    def _pw(cls, v: str) -> str:
        return _check_password(v)

    @model_validator(mode="after")
    def _not_identity(self):
        low = self.password.lower()
        if low in (self.email.lower(), self.email.split("@")[0].lower(), self.username.lower()):
            raise ValueError("Password can't be your email or username.")
        return self


class LoginIn(Strict):
    email: str = Field(max_length=254)
    password: str = Field(max_length=200)


class UsernameIn(Strict):
    username: str = Field(pattern=USERNAME_RE, min_length=3, max_length=30)


class PasswordChangeIn(Strict):
    current: str = Field(default="", max_length=200)
    new: str = Field(max_length=200)

    @field_validator("new")
    @classmethod
    def _pw(cls, v: str) -> str:
        return _check_password(v)


class DeleteAccountIn(Strict):
    confirm: str = Field(max_length=60)   # must equal the username (or email if none)


# ── Imports / match / links / agent ───────────────────────────────────────────
class ApplyImportIn(Strict):
    resume: Resume
    mode: Literal["merge", "replace"] = "merge"
    alsoProfile: bool = True


class GitHubListIn(Strict):
    username: str = Field(default="", pattern=r"^$|^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$", max_length=39)


class GitHubImportIn(Strict):
    username: str = Field(default="", max_length=39)
    repos: list[Annotated[str, Field(pattern=r"^[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}$")]] = Field(min_length=1, max_length=30)
    category: str = S(60)


class MatchIn(Strict):
    jobDescription: str = Field(min_length=20, max_length=20000)
    versionId: str = S(40)        # match a saved version instead of the master resume


class ShareLinkIn(Strict):
    label: str = Field(min_length=1, max_length=120)
    versionId: str = S(40)        # empty = live master resume
    showPhone: bool = False


class DraftBulletsIn(Strict):
    slug: str = Field(pattern=r"^[a-z0-9-]{1,60}$")
