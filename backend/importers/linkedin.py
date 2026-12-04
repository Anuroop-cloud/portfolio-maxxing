"""Import from LinkedIn's own data export (Settings → Data privacy → Get a copy of your data).

Why the export and not scraping or the API: LinkedIn's API doesn't give apps your positions or
skills, and scraping breaks their User Agreement (they sued Proxycurl out of existence in 2025).
The export is your data, handed to you, so importing it is legal and free.

Safety: a ZIP is attacker-controlled input. We only read the known CSV names, cap each file's
uncompressed size (zip-bomb defence), never extract to disk (no path traversal), and cap rows.
"""
import csv
import io
import re
import zipfile

from ..schemas import (Resume, ResumeEducation, ResumeExperience, ResumeHeader, ResumeLink, ResumeProject,
                       ResumeSkills)

MAX_FILE_BYTES = 2 * 1024 * 1024
MAX_ROWS = 200
WANTED = {"profile", "positions", "education", "skills", "projects", "certifications", "email addresses",
          "phonenumbers", "phone numbers", "honors"}


def _read_csvs(data: bytes) -> dict[str, list[dict[str, str]]]:
    try:
        zf = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile:
        raise ValueError("That isn't a ZIP file. Upload the archive LinkedIn emailed you, unzipped files aren't supported.")
    out: dict[str, list[dict[str, str]]] = {}
    for info in zf.infolist()[:500]:
        base = info.filename.rsplit("/", 1)[-1]
        if not base.lower().endswith(".csv"):
            continue
        key = base[:-4].strip().lower()
        if key not in WANTED or info.file_size > MAX_FILE_BYTES:
            continue
        with zf.open(info) as fh:
            raw = fh.read(MAX_FILE_BYTES + 1)[:MAX_FILE_BYTES]
        text = raw.decode("utf-8-sig", errors="replace")
        # Some exports start with a "Notes:" preamble before the header row.
        lines = text.splitlines()
        start = next((i for i, ln in enumerate(lines[:10]) if "," in ln and not ln.lower().startswith("notes")), 0)
        reader = csv.DictReader(io.StringIO("\n".join(lines[start:])))
        rows = []
        for i, row in enumerate(reader):
            if i >= MAX_ROWS:
                break
            rows.append({(k or "").strip().lower(): (v or "").strip() for k, v in row.items()})
        out[key.replace(" ", "")] = rows
    return out


def _col(row: dict[str, str], *names: str) -> str:
    for n in names:
        if row.get(n):
            return row[n]
    return ""


def _date(s: str) -> str:
    """LinkedIn uses 'Jan 2024', '2024', or '01/2024'."""
    s = s.strip()
    if m := re.match(r"^(\d{1,2})/(\d{4})$", s):
        months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()
        return f"{months[int(m.group(1)) - 1]} {m.group(2)}" if 1 <= int(m.group(1)) <= 12 else m.group(2)
    return s


def _bullets(description: str) -> list[str]:
    parts = [p.strip(" •-*–\t") for p in re.split(r"\n|•|•|(?<=\.)\s{2,}", description) if p.strip(" •-*–\t")]
    return [p[:600] for p in parts][:10]


def parse_linkedin_zip(data: bytes) -> dict:
    files = _read_csvs(data)
    if not files:
        raise ValueError("No LinkedIn CSVs found in that ZIP (looked for Profile, Positions, Education, Skills).")
    h = ResumeHeader()
    profile = (files.get("profile") or [{}])[0]
    h.name = f"{_col(profile, 'first name')} {_col(profile, 'last name')}".strip()[:120]
    h.tagline = _col(profile, "headline")[:200]
    h.location = _col(profile, "geo location", "location")[:120]
    emails = files.get("emailaddresses") or []
    primary = next((r for r in emails if _col(r, "primary").lower() == "yes"), emails[0] if emails else {})
    h.email = _col(primary, "email address")[:200]
    phones = files.get("phonenumbers") or []
    if phones:
        h.phone = _col(phones[0], "number")[:40]
    for site in re.findall(r"https?://[^\s,\]]+", _col(profile, "websites")):
        if len(h.links) < 6:
            h.links.append(ResumeLink(label="Website", url=site[:500]))

    experience = [
        ResumeExperience(company=_col(r, "company name")[:120], role=_col(r, "title")[:120], location=_col(r, "location")[:120],
                         start=_date(_col(r, "started on")), end=_date(_col(r, "finished on")) or "Present",
                         bullets=_bullets(_col(r, "description")))
        for r in files.get("positions", []) if _col(r, "company name")
    ][:12]
    education = [
        ResumeEducation(school=_col(r, "school name")[:160], degree=_col(r, "degree name")[:200],
                        detail=_col(r, "notes")[:120], start=_date(_col(r, "start date")), end=_date(_col(r, "end date")))
        for r in files.get("education", []) if _col(r, "school name")
    ][:6]
    projects = [
        ResumeProject(name=_col(r, "title")[:160], link=_col(r, "url")[:500], bullets=_bullets(_col(r, "description"))[:8])
        for r in files.get("projects", []) if _col(r, "title")
    ][:12]
    skills_list = [_col(r, "name")[:120] for r in files.get("skills", []) if _col(r, "name")]
    skills = [ResumeSkills(label="Skills", items=skills_list[:40])] if skills_list else []
    certs = [f"{_col(r, 'name')} — {_col(r, 'authority')}".strip(" —") for r in files.get("certifications", []) if _col(r, "name")]

    resume = Resume(header=h, experience=experience, education=education, projects=projects, skills=skills)
    warnings = []
    if not experience:
        warnings.append("No positions in the export. Did you include 'Positions' when requesting the archive?")
    if certs:
        warnings.append(f"{len(certs)} certification(s) found; certifications aren't a resume section yet.")
    found = sorted(k for k in files)
    filled = sum(bool(x) for x in (h.name, experience, education, skills_list))
    return {"resume": resume.model_dump(), "confidence": round(filled / 4, 2), "warnings": warnings,
            "sections": {"education": len(education), "experience": len(experience), "projects": len(projects),
                         "skills": len(skills_list)}, "files": found}
