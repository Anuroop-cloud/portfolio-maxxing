"""GitHub import: repos → projects with evidence.

"What did I actually do?" For a solo repo, everything. For a team repo, we count only commits
authored by the user (GET /repos/{o}/{r}/commits?author=<login>) and link straight to that list,
so a recruiter sees the user's own work, not the team's.

Everything here is deterministic. The optional AI step (drafting bullets from the README) lives in
backend/ai.py and only ever sees this README text.

Rate limits: anonymous 60 requests/hour per IP; with a user's OAuth token or GITHUB_TOKEN, 5000/hour.
Each imported repo costs ~3 requests (repo is already listed, + readme, languages, commits).
"""
import base64
import re

import httpx
from fastapi import HTTPException

from .. import config

API = "https://api.github.com"
TIMEOUT = httpx.Timeout(15.0, connect=5.0)


class GitHubClient:
    """Thin wrapper so tests can replace `fetch` without patching httpx globally."""

    def __init__(self, token: str = ""):
        self.token = token or config.GITHUB_TOKEN

    def fetch(self, path: str, params: dict | None = None, raw: bool = False):
        headers = {"accept": "application/vnd.github.raw" if raw else "application/vnd.github+json",
                   "x-github-api-version": "2022-11-28", "user-agent": f"{config.APP_NAME}-importer"}
        if self.token:
            headers["authorization"] = f"Bearer {self.token}"
        try:
            r = httpx.get(API + path, params=params, headers=headers, timeout=TIMEOUT)
        except httpx.HTTPError as e:
            raise HTTPException(502, f"Couldn't reach GitHub ({type(e).__name__}).")
        if r.status_code == 404:
            return None
        if r.status_code in (403, 429) and r.headers.get("x-ratelimit-remaining") == "0":
            raise HTTPException(429, "GitHub rate limit reached. Connect GitHub (5000/h) or try again in an hour.")
        if r.status_code == 409:   # empty repository
            return [] if not raw else ""
        if r.status_code >= 400:
            raise HTTPException(502, f"GitHub error {r.status_code}.")
        return r.text if raw else r.json()


def list_repos(client: GitHubClient, username: str, authed_login: str = "") -> list[dict]:
    """Public repos for a username, or (with an OAuth token for that login) the user's own + org repos."""
    if authed_login and authed_login.lower() == username.lower() and client.token:
        data = client.fetch("/user/repos", {"per_page": 100, "sort": "pushed", "affiliation": "owner,collaborator,organization_member"})
    else:
        data = client.fetch(f"/users/{username}/repos", {"per_page": 100, "sort": "pushed", "type": "owner"})
        if data is None:
            raise HTTPException(404, f"GitHub user '{username}' not found.")
    out = []
    for r in data or []:
        out.append({
            "fullName": r["full_name"], "name": r["name"], "description": r.get("description") or "",
            "url": r["html_url"], "homepage": r.get("homepage") or "", "language": r.get("language") or "",
            "stars": r.get("stargazers_count", 0), "fork": r.get("fork", False), "private": r.get("private", False),
            "pushedAt": r.get("pushed_at") or "", "topics": r.get("topics") or [], "archived": r.get("archived", False),
        })
    return out


def repo_details(client: GitHubClient, full_name: str, login: str) -> dict:
    if not re.match(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$", full_name):
        raise HTTPException(400, f"Bad repo name: {full_name}")
    repo = client.fetch(f"/repos/{full_name}")
    if repo is None:
        raise HTTPException(404, f"Repo {full_name} not found (or private).")
    readme = client.fetch(f"/repos/{full_name}/readme", raw=True) or ""
    if isinstance(readme, dict):  # some proxies ignore the raw accept header
        readme = base64.b64decode(readme.get("content", "")).decode("utf-8", "replace")
    languages = client.fetch(f"/repos/{full_name}/languages") or {}
    commits = client.fetch(f"/repos/{full_name}/commits", {"author": login, "per_page": 100}) or []
    return {
        "fullName": full_name, "name": repo["name"], "description": repo.get("description") or "",
        "url": repo["html_url"], "homepage": repo.get("homepage") or "", "stars": repo.get("stargazers_count", 0),
        "pushedAt": repo.get("pushed_at") or "", "topics": repo.get("topics") or [],
        "readme": readme[:60000], "languages": list(languages)[:12],
        "commits": len(commits), "commitsCapped": len(commits) >= 100,
        "commitMessages": [c.get("commit", {}).get("message", "").split("\n")[0][:140] for c in commits[:30]],
        "commitsUrl": f"https://github.com/{full_name}/commits?author={login}",
    }


# ── README → tagline and highlights (no AI) ───────────────────────────────────
_BADGE = re.compile(r"!\[[^\]]*\]\([^)]*\)|<img[^>]*>|<[^>]+>")
_LINK = re.compile(r"\[([^\]]+)\]\([^)]*\)")


def _clean(md_line: str) -> str:
    s = _BADGE.sub("", md_line)
    s = _LINK.sub(r"\1", s)
    s = re.sub(r"`([^`]*)`", r"\1", s)
    s = re.sub(r"^\s*(?:[-*+]|\d+\.)\s+", "", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def readme_summary(readme: str) -> tuple[str, list[str]]:
    """First real paragraph → tagline; bullets under a Features/Highlights-like heading → highlights."""
    lines = readme.splitlines()
    tagline = ""
    in_code = False
    for ln in lines:
        if ln.strip().startswith("```"):
            in_code = not in_code
            continue
        if in_code or ln.lstrip().startswith(("#", ">", "|", "-", "*", "<", "[!")):
            continue
        text = _clean(ln)
        if len(text) > 30:
            tagline = re.split(r"(?<=[.!?])\s", text)[0][:200]
            break
    highlights: list[str] = []
    capture = False
    for ln in lines:
        if re.match(r"^\s*#{1,4}\s", ln):
            capture = bool(re.search(r"feature|highlight|what it does|capabilit|key|overview|why", ln, re.I))
            continue
        if capture and re.match(r"^\s*(?:[-*+]|\d+\.)\s+", ln):
            text = _clean(ln)
            if 15 <= len(text) <= 300:
                highlights.append(text)
        if len(highlights) >= 5:
            break
    return tagline, highlights


def repo_to_project_fields(d: dict) -> dict:
    tagline, highlights = readme_summary(d.get("readme", ""))
    evidence = [{"label": "Repository", "href": d["url"]}]
    if d.get("commits"):
        n = f"{d['commits']}+" if d.get("commitsCapped") else str(d["commits"])
        evidence.append({"label": f"{n} commits by me", "href": d["commitsUrl"]})
    if d.get("homepage", "").startswith("http"):
        evidence.append({"label": "Live demo", "href": d["homepage"]})
    return {
        "title": d["name"].replace("-", " ").replace("_", " ").strip().title() if d["name"].islower() else d["name"],
        "tagline": (d.get("description") or tagline)[:200],
        "stack": list(dict.fromkeys([*d.get("languages", [])[:5], *d.get("topics", [])[:5]]))[:20],
        "highlights": highlights[:5],
        "repo": d["url"], "live": d.get("homepage", "") if d.get("homepage", "").startswith("http") else "",
        "evidence": evidence, "source": "github",
        "signals": {"commits": d.get("commits", 0), "stars": d.get("stars", 0), "pushedAt": d.get("pushedAt", ""),
                    "languages": d.get("languages", [])[:20]},
    }
