"""Rule-based resume PDF parser: no AI, no network, milliseconds per page.

How it works (study this — it's the part interviewers like):
  1. pdfplumber (MIT licence) gives every word with its position, font and size.
  2. Words → lines (same baseline ± a few points). A big horizontal gap splits a line into a
     left part and a right part — that's how "Company ........ Jan 2024 – Present" is read.
  3. Lines → sections, by matching short lines against known headings ("Experience", "Projects"…).
  4. Each section has its own small parser: entry headers are non-bullet lines, bullets start with
     a bullet glyph, and an indented line right after a bullet continues it.
  5. Bold runs are kept as **bold**, PDF link annotations give real URLs for "GitHub"/"LinkedIn".
  6. A confidence score + warnings say how much to trust the result. Low confidence is where an
     LLM fallback (optional, user's own key) would earn its cost.

Limits, stated honestly: designed for text-based, single-column resumes (most ATS-friendly ones).
Two-column layouts and scanned images parse poorly; the confidence score drops and says so.
"""
import io
import re
from dataclasses import dataclass, field

from ..schemas import (Resume, ResumeEducation, ResumeExperience, ResumeHeader, ResumeLink, ResumeProject,
                       ResumeSkills)

BULLETS = {"•", "●", "▪", "◦", "‣", "∙", "·", "-", "–", "*", "○", "■", "□", "➢", "►", "✓"}
HEADINGS = {
    "education": ["education", "academics", "academic background", "education and training"],
    "experience": ["experience", "work experience", "professional experience", "employment", "employment history",
                   "work history", "internships", "internship", "experience and internships"],
    "projects": ["projects", "personal projects", "academic projects", "selected projects", "key projects",
                 "technical projects", "side projects"],
    "skills": ["skills", "technical skills", "skills and tools", "core skills", "technologies", "tech stack",
               "skills & interests", "skills and interests", "tools and technologies", "technical proficiencies"],
    "summary": ["summary", "profile", "objective", "about", "about me", "professional summary", "career objective"],
    "other": ["certifications", "certificates", "achievements", "awards", "honors", "honours", "activities",
              "extracurricular activities", "leadership", "publications", "positions of responsibility",
              "languages", "interests", "hobbies", "volunteering", "references", "coursework", "relevant coursework"],
}
_HEADING_LOOKUP = {h: sec for sec, hs in HEADINGS.items() for h in hs}

MONTH = r"(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|month)"
DATE = rf"(?:{MONTH}\.?\s+\d{{4}}|\d{{1,2}}/\d{{4}}|\d{{4}}|present|current|now|ongoing|expected\s+\d{{4}})"
DATE_RANGE = re.compile(rf"({DATE})(?:\s*(?:–|-|—|to)\s*({DATE}))?", re.I)
EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
PHONE = re.compile(r"(?:\+?\d[\d\s().-]{8,}\d)")
URL = re.compile(r"(?:https?://|www\.)[^\s|,]+|(?:linkedin\.com|github\.com)/[^\s|,]+", re.I)


_CID = re.compile(r"^\(cid:\d+\)$")   # glyphs without a unicode mapping: in resumes, almost always the bullet


def is_bullet_token(t: str) -> bool:
    return t in BULLETS or bool(_CID.match(t))


@dataclass
class Word:
    text: str
    x0: float
    x1: float
    top: float
    size: float
    bold: bool
    italic: bool


@dataclass
class Line:
    words: list[Word]
    page: int
    links: list[str] = field(default_factory=list)

    @property
    def top(self) -> float: return self.words[0].top
    @property
    def x0(self) -> float: return self.words[0].x0
    @property
    def size(self) -> float: return max(w.size for w in self.words)

    def segments(self, gap: float = 18.0) -> list[list[Word]]:
        segs, cur = [], [self.words[0]]
        for prev, w in zip(self.words, self.words[1:]):
            if w.x0 - prev.x1 > gap:
                segs.append(cur)
                cur = []
            cur.append(w)
        segs.append(cur)
        return segs

    @property
    def is_bullet(self) -> bool:
        return is_bullet_token(self.words[0].text) or self.words[0].text[:1] in BULLETS - {"-", "*"} and len(self.words[0].text) > 1


def join(words: list[Word], keep_bold: bool = True) -> str:
    """Rebuild text: no space where words touch (font changes split words mid-token), **bold** runs kept."""
    out, bold_open = "", False
    for i, w in enumerate(words):
        touching = i > 0 and w.x0 - words[i - 1].x1 < 0.8
        text = w.text
        if keep_bold and w.bold != bold_open:
            if bold_open:
                out = out.rstrip() + "**"
            sep = "" if (touching or i == 0) else " "
            out += sep + ("**" if w.bold else "")
            bold_open = w.bold
            out += text
            continue
        out += ("" if touching or i == 0 else " ") + text
    if bold_open:
        out += "**"
    out = re.sub(r"\s+([,.;:)])", r"\1", out)        # "authorization ," -> "authorization,"
    out = re.sub(r"\*\*\s*\*\*", "", out)             # empty bold runs
    return out.strip()


def plain(words: list[Word]) -> str:
    return join(words, keep_bold=False)


# ── 1–2. Words and lines ──────────────────────────────────────────────────────
def _read_lines(data: bytes) -> tuple[list[Line], int]:
    import pdfplumber
    lines: list[Line] = []
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        n_pages = len(pdf.pages)
        for pi, page in enumerate(pdf.pages[:4]):          # resumes longer than 4 pages: rest ignored
            raw = page.extract_words(extra_attrs=["size", "fontname"], use_text_flow=False, keep_blank_chars=False)
            words = []
            for w in raw:
                font = w["fontname"].split("+")[-1].lower()
                bold = any(k in font for k in ("bold", "bx", "black", "heavy", "semibold", "demi")) or font.endswith("-b")
                italic = any(k in font for k in ("italic", "oblique", "ti1", "cmti", "-it"))
                words.append(Word(w["text"], w["x0"], w["x1"], w["top"] + w["size"], w["size"], bold, italic))
            words.sort(key=lambda w: (round(w.top), w.x0))
            # cluster by baseline; small glyphs (bullets) sit a little lower, so tolerance is ~3pt
            rows: list[list[Word]] = []
            for w in sorted(words, key=lambda w: w.top):
                if rows and abs(rows[-1][-1].top - w.top) <= 3.2:
                    rows[-1].append(w)
                else:
                    rows.append([w])
            links = [(h.get("uri", ""), h["top"], h["bottom"], h["x0"], h["x1"]) for h in (page.hyperlinks or []) if h.get("uri")]
            for row in rows:
                row.sort(key=lambda w: w.x0)
                ln = Line(row, pi)
                for uri, t, b, x0, x1 in links:
                    if any(t - 2 <= w.top - w.size / 2 <= b + 2 and x0 - 2 <= (w.x0 + w.x1) / 2 <= x1 + 2 for w in row):
                        ln.links.append(uri)
                lines.append(ln)
    return lines, n_pages


# ── 3. Sections ───────────────────────────────────────────────────────────────
def _heading_of(line: Line) -> str | None:
    text = re.sub(r"[^a-z& ]", "", plain(line.words).lower()).strip()
    if not text or len(text) > 40 or line.is_bullet:
        return None
    return _HEADING_LOOKUP.get(text.replace(" & ", " and ")) or _HEADING_LOOKUP.get(text)


def _split_dates(text: str) -> tuple[str, str, str]:
    """('Jan 2024 – Present' somewhere in text) -> (rest, start, end)."""
    m = None
    for m in DATE_RANGE.finditer(text):
        pass  # last match: dates are usually at the end of the line
    if not m:
        return text, "", ""
    start, end = m.group(1), m.group(2) or ""
    rest = (text[:m.start()] + text[m.end():]).strip(" |,–-—")
    if not end and start.lower().startswith("expected"):
        return rest, "", start
    return rest, _tidy_date(start), _tidy_date(end)


def _tidy_date(d: str) -> str:
    d = d.strip()
    return d[:1].upper() + d[1:] if d.lower() in ("present", "current", "now", "ongoing") else d


def _looks_like_date(text: str) -> bool:
    m = DATE_RANGE.search(text)
    return bool(m) and len(text) - (m.end() - m.start()) < 6


# ── 4. Section parsers ────────────────────────────────────────────────────────
@dataclass
class Entry:
    headers: list[Line] = field(default_factory=list)
    bullets: list[str] = field(default_factory=list)


def _entries(lines: list[Line]) -> list[Entry]:
    entries: list[Entry] = []
    left_margin = min((ln.x0 for ln in lines), default=0)
    last_bullet_x = None
    for ln in lines:
        if ln.is_bullet:
            if not entries:
                entries.append(Entry())
            words = ln.words[1:] if is_bullet_token(ln.words[0].text) else ln.words
            if not is_bullet_token(ln.words[0].text):
                words = [Word(ln.words[0].text[1:].strip(), *[getattr(ln.words[0], f) for f in ("x0", "x1", "top", "size", "bold", "italic")])] + ln.words[1:]
            entries[-1].bullets.append(join(words))
            last_bullet_x = words[0].x0 if words else None
            continue
        if entries and entries[-1].bullets and last_bullet_x is not None and ln.x0 >= last_bullet_x - 3 and ln.x0 > left_margin + 6:
            entries[-1].bullets[-1] = (entries[-1].bullets[-1] + " " + join(ln.words)).replace("** **", " ")
            continue
        if not entries or entries[-1].bullets:
            entries.append(Entry())
        entries[-1].headers.append(ln)
        last_bullet_x = None
    return entries


def _header_parts(entry: Entry) -> list[tuple[str, str]]:
    """Each header line as (left text, right text)."""
    parts = []
    for ln in entry.headers:
        segs = ln.segments()
        left = plain(segs[0])
        right = " ".join(plain(s) for s in segs[1:])
        parts.append((left, right))
    return parts


def parse_experience(lines: list[Line]) -> list[ResumeExperience]:
    out = []
    for e in _entries(lines):
        parts = _header_parts(e)
        if not parts:
            continue
        company = role = location = start = end = ""
        texts = []
        for left, right in parts:
            for t in (left, right):
                if not t:
                    continue
                if not (start or end) and DATE_RANGE.search(t) and _looks_like_date(t):
                    _, start, end = _split_dates(t)
                elif not (start or end) and DATE_RANGE.search(t) and re.search(r"(–|-|—|to)\s*(present|current|\d{4})", t, re.I):
                    rest, start, end = _split_dates(t)
                    texts.append(rest)
                else:
                    texts.append(t)
        # Common layouts: [Company, Role, Location] or [Role, Company, Location] or "Role at Company"
        texts = [t for t in texts if t]
        if len(texts) >= 1:
            company = texts[0]
        if len(texts) >= 2:
            role = texts[1] if not _looks_like_location(texts[1]) else ""
        locs = [t for t in texts[1:] if _looks_like_location(t)]
        if locs:
            location = locs[-1]
        if len(texts) >= 3 and not role:
            role = texts[2]
        if " at " in company and not role:
            role, company = [x.strip() for x in company.split(" at ", 1)]
        out.append(ResumeExperience(company=company[:120], role=role[:120], location=location[:120],
                                    start=start[:40], end=end[:40], bullets=[b[:600] for b in e.bullets[:10]]))
    return out[:12]


def _looks_like_location(t: str) -> bool:
    return bool(re.search(r"\b(remote|hybrid|on-?site)\b", t, re.I)) or bool(re.match(r"^[A-Z][\w .'-]+,\s*[A-Z][\w .'-]+$", t)) \
        or t.lower() in {"india", "usa", "uk", "remote"}


def parse_projects(lines: list[Line]) -> list[ResumeProject]:
    out = []
    for e in _entries(lines):
        if not e.headers:
            continue
        first = e.headers[0]
        segs = first.segments()
        left = join(segs[0], keep_bold=False)
        name, _, stack = left.partition("|")
        _, start, end = _split_dates(" ".join(plain(s) for s in segs[1:]))
        link = next((u for ln in e.headers for u in ln.links), "")
        if not link:
            m = URL.search(" ".join(plain(ln.words) for ln in e.headers))
            link = m.group(0) if m else ""
        out.append(ResumeProject(name=name.strip()[:160], stack=stack.strip()[:200], link=link[:500],
                                 bullets=[b[:600] for b in e.bullets[:8]]))
        _ = (start, end)
    return out[:12]


def parse_education(lines: list[Line]) -> list[ResumeEducation]:
    out = []
    for e in _entries(lines):
        parts = _header_parts(e)
        if not parts:
            continue
        school, loc = parts[0]
        degree = detail = start = end = ""
        if loc and _looks_like_date(loc):
            _, start, end = _split_dates(loc)
            loc = ""
        if len(parts) > 1:
            deg_line, right = parts[1]
            if right and DATE_RANGE.search(right):
                _, start, end = _split_dates(right)
            elif DATE_RANGE.search(deg_line):
                deg_line, start, end = _split_dates(deg_line)
            sep = " — " if " — " in deg_line else (" - " if " - " in deg_line else ", ")
            degree, _, detail = deg_line.partition(sep)
        out.append(ResumeEducation(school=school[:160], location=loc[:120], degree=degree.strip()[:200],
                                   detail=detail.strip()[:120], start=start[:40], end=end[:40]))
    return out[:6]


def parse_skills(lines: list[Line]) -> list[ResumeSkills]:
    groups: list[ResumeSkills] = []
    for ln in lines:
        text = plain(ln.words[1:] if ln.is_bullet else ln.words)
        if ":" in text:
            label, _, items = text.partition(":")
            if len(label) <= 40:
                groups.append(ResumeSkills(label=label.strip()[:60], items=_items(items)))
                continue
        if groups:   # continuation of the previous group's item list
            tail = _items(text)
            if groups[-1].items and tail and not text.strip().startswith(","):
                groups[-1].items[-1] = (groups[-1].items[-1] + " " + tail[0]).strip()[:120]
                tail = tail[1:]
            groups[-1].items += tail
        else:
            groups.append(ResumeSkills(label="Skills", items=_items(text)))
    for g in groups:
        g.items = [i[:120] for i in g.items if i][:40]
    return groups[:10]


def _items(text: str) -> list[str]:
    return [i.strip(" .") for i in re.split(r",|;|\s\|\s|•", text) if i.strip(" .")]


# ── 5. Header (name, contact) ─────────────────────────────────────────────────
def parse_header(lines: list[Line]) -> ResumeHeader:
    h = ResumeHeader()
    if not lines:
        return h
    name_line = max(lines[:6], key=lambda ln: ln.size)
    h.name = plain(name_line.words)[:120]
    text_lines = [ln for ln in lines if ln is not name_line]
    blob = " | ".join(plain(ln.words) for ln in text_lines)
    if m := EMAIL.search(blob):
        h.email = m.group(0)
    if m := PHONE.search(blob):
        h.phone = re.sub(r"\s+", " ", m.group(0)).strip()
    seen = set()
    for ln in text_lines:
        for uri in ln.links:
            if uri.startswith("mailto:") or uri.startswith("tel:") or uri in seen:
                continue
            seen.add(uri)
            h.links.append(ResumeLink(label=_link_label(uri), url=uri[:500]))
    for m in URL.finditer(blob):
        u = m.group(0)
        if not u.startswith("http"):
            u = "https://" + u
        if u not in seen and len(h.links) < 6:
            seen.add(u)
            h.links.append(ResumeLink(label=_link_label(u), url=u[:500]))
    h.links = h.links[:6]
    # tagline: a non-contact line (often italic) e.g. "Backend & AI · Distributed systems"
    for ln in text_lines:
        t = plain(ln.words)
        if t and not EMAIL.search(t) and not PHONE.search(t) and not URL.search(t) and "|" not in t and len(t) > 12:
            h.tagline = t[:200]
            break
    for ln in text_lines:
        for part in re.split(r"\s*\|\s*", plain(ln.words)):
            if _looks_like_location(part) and not EMAIL.search(part):
                h.location = part[:120]
                break
    return h


def _link_label(uri: str) -> str:
    u = uri.lower()
    for host, label in (("linkedin", "LinkedIn"), ("github", "GitHub"), ("gitlab", "GitLab"), ("leetcode", "LeetCode"),
                        ("kaggle", "Kaggle"), ("medium", "Medium"), ("dribbble", "Dribbble"), ("behance", "Behance")):
        if host in u:
            return label
    return "Website"


# ── 6. Entry point ────────────────────────────────────────────────────────────
def parse_resume_pdf(data: bytes) -> dict:
    """Returns {"resume": Resume dict, "confidence": 0..1, "warnings": [...], "sections": {...}}."""
    if not data.startswith(b"%PDF"):
        raise ValueError("Not a PDF file.")
    lines, n_pages = _read_lines(data)
    warnings: list[str] = []
    if not lines:
        return {"resume": Resume(header=ResumeHeader()).model_dump(), "confidence": 0.0, "sections": {},
                "warnings": ["No text found. This looks like a scanned image; export your resume as a text PDF."]}
    if n_pages > 4:
        warnings.append(f"Only the first 4 of {n_pages} pages were read.")

    buckets: dict[str, list[Line]] = {"header": []}
    current = "header"
    found: list[str] = []
    for ln in lines:
        sec = _heading_of(ln)
        if sec:
            current = sec if sec not in buckets or sec == "other" else sec
            buckets.setdefault(current, [])
            found.append(sec)
            continue
        buckets.setdefault(current, []).append(ln)

    resume = Resume(
        header=parse_header(buckets.get("header", [])),
        education=parse_education(buckets.get("education", [])),
        experience=parse_experience(buckets.get("experience", [])),
        projects=parse_projects(buckets.get("projects", [])),
        skills=parse_skills(buckets.get("skills", [])),
    )
    order = [s for s in dict.fromkeys(found) if s in ("education", "experience", "projects", "skills")]
    resume.sectionOrder = order + [s for s in ("education", "experience", "projects", "skills") if s not in order]

    # ── Confidence: what a careful human would check first ──
    checks = {
        "name": bool(resume.header.name) and len(resume.header.name.split()) <= 5,
        "email": bool(resume.header.email),
        "sections": len(set(found) & {"education", "experience", "projects", "skills"}) >= 2,
        "experience_dates": all(x.start or x.end for x in resume.experience) if resume.experience else True,
        "entries_have_bullets": all(x.bullets for x in [*resume.experience, *resume.projects]) if (resume.experience or resume.projects) else False,
        "skills": any(g.items for g in resume.skills),
        "single_column": not _looks_two_column(lines),
    }
    if not checks["single_column"]:
        warnings.append("This looks like a two-column layout. Check every section — text may be mixed up.")
    if not checks["sections"]:
        warnings.append("Couldn't find standard section headings (Experience, Projects, Skills…).")
    if not checks["email"]:
        warnings.append("No email address found.")
    if resume.experience and not checks["experience_dates"]:
        warnings.append("Some experience entries have no dates.")
    if "other" in found:
        warnings.append("Sections like certifications or achievements aren't imported yet; add them by hand.")
    confidence = round(sum(checks.values()) / len(checks), 2)
    sections = {k: len(getattr(resume, k)) for k in ("education", "experience", "projects", "skills")}
    return {"resume": resume.model_dump(), "confidence": confidence, "warnings": warnings, "sections": sections,
            "checks": checks}


def _looks_two_column(lines: list[Line]) -> bool:
    """Many lines whose words have a large gap in the middle of the page = two columns."""
    if len(lines) < 15:
        return False
    xs = [w.x1 for ln in lines for w in ln.words]
    width = max(xs) - min(ln.x0 for ln in lines)
    mid_starts = sum(1 for ln in lines if any(0.35 * width < s[0].x0 - lines[0].x0 < 0.65 * width
                                              for s in ln.segments(30)[1:]))
    return mid_starts / len(lines) > 0.35
