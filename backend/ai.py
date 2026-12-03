"""Resume tailoring with the owner's own Claude or OpenAI key.

Design:
  * The model edits JSON, never LaTeX. Output is validated against the Resume schema.
  * Facts are pinned: header, education and every entry's company/role/dates/location/link are
    copied back from the master, so the model can't "adjust" them.
  * The honesty guard then rejects invented entries or skills, and warns on numbers that
    don't appear anywhere in the master (a common way LLMs inflate impact).
"""
import json
import re

import httpx
from fastapi import HTTPException
from pydantic import ValidationError

from .schemas import Resume

DEFAULT_MODELS = {"anthropic": "claude-sonnet-5-5", "openai": "gpt-6.2-sol"}
TIMEOUT = httpx.Timeout(90.0, connect=10.0)

SYSTEM_PROMPT = """You tailor a software engineer's resume to a specific job description.

You receive the MASTER resume (the only source of truth), optionally a CURRENT DRAFT, the job
description, and the candidate's instructions. Return ONLY a JSON object:
{"resume": <resume JSON with exactly the same schema as the input>, "notes": "<2-5 short sentences on what you changed and why>"}

Hard rules — violating any of them makes the output unusable:
1. Never invent experience, projects, employers, degrees, skills, tools, metrics, numbers or outcomes.
   Every claim must be supported by the MASTER resume.
2. You MAY: reorder sections/entries/bullets, drop less relevant bullets or projects, rephrase bullets
   to foreground skills the job asks for, merge two bullets that say related things, shorten text,
   and reorder or drop skill items.
3. Keep company, role, dates, location, school, degree, project names and links exactly as in MASTER.
4. Skills may only contain items that already appear in MASTER's skills.
5. Keep **bold** markup on a few key terms per bullet, like the master does. Keep bullets concise
   (one or two lines) so the resume stays one page.
6. If the job asks for something the candidate lacks, do not add it; mention the gap in notes."""


# ── Provider calls ────────────────────────────────────────────────────────────
def _call_anthropic(key: str, model: str, system: str, messages: list[dict]) -> str:
    r = httpx.post(
        "https://api.anthropic.com/v1/messages",
        headers={"x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json"},
        json={"model": model, "max_tokens": 8000, "system": system, "messages": messages},
        timeout=TIMEOUT,
    )
    _raise_for_provider(r, "Anthropic")
    return "".join(b.get("text", "") for b in r.json().get("content", []) if b.get("type") == "text")


def _call_openai(key: str, model: str, system: str, messages: list[dict]) -> str:
    r = httpx.post(
        "https://api.openai.com/v1/chat/completions",
        headers={"authorization": f"Bearer {key}", "content-type": "application/json"},
        json={"model": model, "messages": [{"role": "system", "content": system}, *messages],
              "response_format": {"type": "json_object"}},
        timeout=TIMEOUT,
    )
    _raise_for_provider(r, "OpenAI")
    return r.json()["choices"][0]["message"]["content"] or ""


def _raise_for_provider(r: httpx.Response, name: str) -> None:
    if r.status_code < 400:
        return
    try:
        detail = r.json().get("error", {})
        msg = detail.get("message") if isinstance(detail, dict) else str(detail)
    except ValueError:
        msg = r.text[:200]
    # Never echo request headers (they contain the key); only the provider's message.
    status = 400 if r.status_code in (400, 401, 403, 404) else 502
    raise HTTPException(status, f"{name} error ({r.status_code}): {msg}")


def call_model(provider: str, key: str, model: str, system: str, messages: list[dict]) -> str:
    try:
        fn = _call_anthropic if provider == "anthropic" else _call_openai
        return fn(key, model or DEFAULT_MODELS[provider], system, messages)
    except httpx.TimeoutException:
        raise HTTPException(504, "The model took too long to respond. Try again or use a faster model.")
    except httpx.HTTPError as e:
        raise HTTPException(502, f"Could not reach the provider: {type(e).__name__}")


# ── Output parsing ────────────────────────────────────────────────────────────
def extract_json(text: str) -> dict:
    """Models sometimes wrap JSON in prose or ``` fences; take the outermost object."""
    text = text.strip()
    fence = re.search(r"```(?:json)?\s*(\{.*\})\s*```", text, re.S)
    if fence:
        text = fence.group(1)
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end <= start:
        raise ValueError("no JSON object in model output")
    return json.loads(text[start:end + 1])


# ── Fact pinning + honesty guard ──────────────────────────────────────────────
def _norm(s: str) -> str:
    return re.sub(r"\s+", " ", s.replace("**", "")).strip().lower()


def pin_facts(master: Resume, draft: Resume) -> Resume:
    """Copy non-negotiable fields from master onto matching draft entries."""
    d = draft.model_copy(deep=True)
    d.header = master.header.model_copy(deep=True)
    d.education = [e.model_copy(deep=True) for e in master.education]
    by_company = {(_norm(x.company), _norm(x.role)): x for x in master.experience}
    by_company_only = {_norm(x.company): x for x in master.experience}
    for x in d.experience:
        m = by_company.get((_norm(x.company), _norm(x.role))) or by_company_only.get(_norm(x.company))
        if m:
            x.company, x.role, x.start, x.end, x.location = m.company, m.role, m.start, m.end, m.location
    by_project = {_norm(p.name.split(" — ")[0]): p for p in master.projects}
    for p in d.projects:
        m = by_project.get(_norm(p.name.split(" — ")[0]))
        if m:
            p.name, p.link, p.stack = m.name, m.link, m.stack
    return d


_NUM = re.compile(r"\d+(?:[.,]\d+)?\s*(?:%|x|k|m|\+)?", re.I)


def honesty_check(master: Resume, draft: Resume) -> tuple[list[str], list[str]]:
    """Returns (errors, warnings). Errors block saving; warnings are shown for review."""
    errors, warnings = [], []
    m_companies = {_norm(x.company) for x in master.experience}
    for x in draft.experience:
        if _norm(x.company) not in m_companies:
            errors.append(f"Experience '{x.company}' is not in your master resume.")
    m_projects = {_norm(p.name.split(" — ")[0]) for p in master.projects}
    for p in draft.projects:
        if _norm(p.name.split(" — ")[0]) not in m_projects:
            errors.append(f"Project '{p.name}' is not in your master resume.")
    m_skills = {_norm(i) for g in master.skills for i in g.items}
    for g in draft.skills:
        for i in g.items:
            if _norm(i) not in m_skills:
                errors.append(f"Skill '{i}' is not in your master resume. Add it there first if it's true.")
    master_text = _norm(master.model_dump_json())
    master_nums = {n.strip().lower() for n in _NUM.findall(master_text)}
    for x in [*draft.experience, *draft.projects]:
        for b in x.bullets:
            for n in _NUM.findall(_norm(b)):
                if n.strip().lower() not in master_nums:
                    warnings.append(f"New number '{n.strip()}' in: “{b[:90]}…” — check it is true.")
    return errors, warnings


def tailor(provider: str, key: str, model: str, master: Resume, job: str, instructions: str,
           draft: Resume | None, history: list[dict]) -> dict:
    payload = {"MASTER": master.model_dump(), "JOB_DESCRIPTION": job, "INSTRUCTIONS": instructions or "(none)"}
    if draft is not None:
        payload["CURRENT_DRAFT"] = draft.model_dump()
    messages = [*history, {"role": "user", "content": json.dumps(payload, ensure_ascii=False)}]

    last_error = ""
    for attempt in range(2):  # one retry with the validation error fed back
        if attempt:
            messages = [*messages, {"role": "user", "content":
                        f"Your previous output was invalid: {last_error}. Return only the JSON object."}]
        raw = call_model(provider, key, model, SYSTEM_PROMPT, messages)
        try:
            data = extract_json(raw)
            result = Resume.model_validate(data.get("resume", data))
            notes = str(data.get("notes", ""))[:2000]
            break
        except (ValueError, ValidationError) as e:
            last_error = str(e)[:800]
    else:
        raise HTTPException(502, "The model returned invalid resume JSON twice. Try again or switch model.")

    result = pin_facts(master, result)
    errors, warnings = honesty_check(master, result)
    return {"resume": result.model_dump(), "notes": notes, "errors": errors, "warnings": warnings}


def test_key(provider: str, key: str, model: str) -> str:
    out = call_model(provider, key, model, "Reply with the single word: ok",
                     [{"role": "user", "content": "ping"}])
    return out.strip()[:40]
