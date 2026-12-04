"""Job-description match — deterministic, no AI, explainable.

score = weight of JD skills your resume mentions / weight of all JD skills found.
A skill's weight is higher when the JD repeats it or puts it under "requirements/must have".

The useful output isn't the number (it's a simulation; real ATSs differ per employer). It's three lists:
  matched        – in the JD and on your resume
  provable       – in the JD, NOT on this resume, but you have evidence (projects, GitHub languages,
                   profile skills). Add these honestly.
  missing        – in the JD and nowhere in your evidence. Don't add them; learn them or skip the job.
"""
import re

# canonical name -> aliases (lowercase unless listed in CASE_SENSITIVE). Keep it boring and maintainable.
TAXONOMY: dict[str, list[str]] = {
    # languages
    "Python": ["python", "python3"], "JavaScript": ["javascript", "js", "ecmascript", "es6"],
    "TypeScript": ["typescript", "ts"], "Java": ["java"], "C++": ["c++", "cpp"], "C#": ["c#", "csharp", ".net c#"],
    "C": ["C"], "Go": ["Go", "golang"], "Rust": ["rust"], "Kotlin": ["kotlin"], "Swift": ["Swift"],
    "Ruby": ["ruby"], "PHP": ["php"], "Scala": ["scala"], "R": ["R"], "SQL": ["sql"], "Bash": ["bash", "shell scripting", "shell"],
    "Dart": ["dart"], "Elixir": ["elixir"], "Haskell": ["haskell"], "MATLAB": ["matlab"], "Solidity": ["solidity"],
    # web / backend
    "React": ["React", "react.js", "reactjs"], "Next.js": ["next.js", "nextjs"], "Vue": ["vue", "vue.js", "vuejs"],
    "Angular": ["angular"], "Svelte": ["svelte", "sveltekit"], "Node.js": ["node.js", "nodejs", "node"],
    "Express": ["express.js", "expressjs", "Express"], "FastAPI": ["fastapi"], "Django": ["django"], "Flask": ["Flask"],
    "Spring": ["spring boot", "springboot", "Spring"], "Rails": ["ruby on rails", "rails"], "Laravel": ["laravel"],
    "GraphQL": ["graphql"], "REST": ["rest api", "rest apis", "restful", "REST"], "gRPC": ["grpc"],
    "WebSockets": ["websocket", "websockets", "socket.io"], "HTML": ["html", "html5"], "CSS": ["css", "css3", "tailwind", "tailwindcss", "sass"],
    "Microservices": ["microservices", "microservice"], "Event-driven architecture": ["event-driven", "event driven"],
    "asyncio": ["asyncio", "async/await", "asynchronous programming"],
    # data
    "PostgreSQL": ["postgresql", "postgres"], "MySQL": ["mysql"], "MongoDB": ["mongodb", "mongo"], "Redis": ["redis"],
    "SQLite": ["sqlite"], "DynamoDB": ["dynamodb"], "Cassandra": ["cassandra"], "Elasticsearch": ["elasticsearch", "opensearch"],
    "Kafka": ["kafka"], "RabbitMQ": ["rabbitmq"], "Celery": ["celery"], "Spark": ["spark", "pyspark"],
    "Airflow": ["airflow"], "dbt": ["dbt"], "Snowflake": ["snowflake"], "BigQuery": ["bigquery"],
    "Pandas": ["pandas"], "NumPy": ["numpy"], "Data modeling": ["data modeling", "data modelling", "schema design"],
    "ETL": ["etl", "elt", "data pipelines", "data pipeline"],
    # AI / ML
    "Machine learning": ["machine learning", "ml"], "Deep learning": ["deep learning"], "NLP": ["nlp", "natural language processing"],
    "Computer vision": ["computer vision", "opencv"], "PyTorch": ["pytorch", "torch"], "TensorFlow": ["tensorflow", "keras"],
    "scikit-learn": ["scikit-learn", "sklearn"], "LLMs": ["llm", "llms", "large language model", "large language models"],
    "RAG": ["rag", "retrieval-augmented generation", "retrieval augmented generation"],
    "LangChain": ["langchain"], "LangGraph": ["langgraph"], "LlamaIndex": ["llamaindex", "llama index"],
    "AI agents": ["ai agents", "agentic", "multi-agent", "agents"], "Prompt engineering": ["prompt engineering"],
    "Fine-tuning": ["fine-tuning", "fine tuning", "finetuning", "lora"], "Vector databases": ["vector database", "vector databases", "pinecone", "weaviate", "pgvector", "chroma", "faiss"],
    "Embeddings": ["embeddings", "embedding"], "Hugging Face": ["hugging face", "huggingface", "transformers"],
    "OpenAI API": ["openai"], "Claude / Anthropic API": ["anthropic", "claude"], "Gemini": ["gemini"],
    "LLM evaluation": ["llm evaluation", "evals", "model evaluation"], "MLOps": ["mlops", "mlflow", "kubeflow"],
    "Tool calling": ["tool calling", "function calling", "tool use"], "Pydantic": ["pydantic"],
    # cloud / devops
    "AWS": ["aws", "amazon web services", "ec2", "s3", "lambda"], "GCP": ["gcp", "google cloud"], "Azure": ["azure"],
    "Docker": ["docker", "containers", "containerization"], "Kubernetes": ["kubernetes", "k8s", "eks", "gke"],
    "Terraform": ["terraform", "infrastructure as code", "iac"], "CI/CD": ["ci/cd", "cicd", "github actions", "jenkins", "gitlab ci"],
    "Linux": ["linux", "unix"], "Git": ["git", "github", "gitlab"], "Nginx": ["nginx"], "Serverless": ["serverless"],
    "Vercel": ["vercel"], "Observability": ["observability", "prometheus", "grafana", "opentelemetry", "datadog", "monitoring", "logging"],
    # security / systems
    "Authentication": ["authentication", "oauth", "oauth2", "openid connect", "oidc", "jwt", "sso"],
    "Authorization / RBAC": ["authorization", "rbac", "access control", "abac"], "Security": ["security", "owasp", "appsec"],
    "Distributed systems": ["distributed systems", "distributed system"], "System design": ["system design", "scalability", "high availability"],
    "Concurrency": ["concurrency", "multithreading", "parallelism"], "Networking": ["networking", "tcp/ip", "http"],
    "Compilers": ["compiler", "compilers", "parsers", "interpreters"], "Data structures & algorithms": ["data structures", "algorithms", "dsa"],
    "Multi-tenancy": ["multi-tenant", "multi tenant", "multitenancy", "multi-tenancy"],
    # practices / tools
    "Testing": ["unit testing", "integration testing", "pytest", "jest", "testing", "tdd"], "Agile": ["agile", "scrum"],
    "Figma": ["figma"], "Postman": ["postman"], "Jira": ["jira"],
}
CASE_SENSITIVE = {"C", "Go", "R", "Swift", "React", "Express", "Flask", "Spring", "REST"}
REQUIRED_HINT = re.compile(r"(require|must|qualification|you have|you'll need|what we.re looking|minimum|basic)", re.I)
NICE_HINT = re.compile(r"(nice to have|bonus|preferred|plus|good to have)", re.I)


def _pattern(alias: str, case_sensitive: bool) -> re.Pattern:
    esc = re.escape(alias)
    # Boundaries that treat + # . / as word characters, so "C" doesn't match "C++" or "C#",
    # "Go" doesn't match "Google", and "node" doesn't match "nodes"' prefix.
    return re.compile(rf"(?<![A-Za-z0-9+#/]){esc}(?![A-Za-z0-9+#]|\.[A-Za-z])", 0 if case_sensitive else re.I)


_COMPILED = [(canon, [_pattern(a, canon in CASE_SENSITIVE and a == a.strip() and a[:1].isupper() and len(a) <= 7) for a in aliases])
             for canon, aliases in TAXONOMY.items()]


def find_skills(text: str) -> dict[str, int]:
    """canonical skill -> number of mentions."""
    found: dict[str, int] = {}
    for canon, pats in _COMPILED:
        n = sum(len(p.findall(text)) for p in pats)
        if n:
            found[canon] = n
    # "Go" as a verb ("go to market", "Go-getter") is common; require a tech-ish neighbour.
    if "Go" in found and not re.search(r"\b((?i:golang)|Go (?:developer|engineer|services?|backend|microservices)|in Go\b|Go,|, Go\b|Go\s*(?:/|and|or)\s*[A-Z])", text):
        found.pop("Go")
    if "R" in found and not re.search(r"(\bR programming|\bR,|, R\b|\bR and Python|\bPython and R\b|\bR/)", text):
        found.pop("R")
    return found


def _weights(jd: str) -> dict[str, float]:
    weights: dict[str, float] = {}
    section_weight = 1.0
    for line in jd.splitlines():
        if NICE_HINT.search(line) and len(line) < 80:
            section_weight = 0.5
        elif REQUIRED_HINT.search(line) and len(line) < 80:
            section_weight = 1.5
        for canon, n in find_skills(line).items():
            weights[canon] = weights.get(canon, 0) + section_weight * min(n, 3)
    return {k: round(min(v, 6.0), 2) for k, v in weights.items()}


def _resume_text(resume: dict) -> str:
    parts = [resume["header"].get("tagline", "")]
    for x in resume.get("experience", []):
        parts += [x["role"], *x["bullets"]]
    for p in resume.get("projects", []):
        parts += [p["name"], p["stack"], *p["bullets"]]
    for g in resume.get("skills", []):
        parts += g["items"]
    return "\n".join(parts).replace("**", "")


def _evidence_text(content: dict) -> tuple[str, dict[str, list[str]]]:
    """Text from the profile (projects, stacks, GitHub languages, skills) + where each piece came from."""
    chunks, sources = [], {}
    for p in content.get("projects", []):
        t = " ".join([p["title"], p["tagline"], *p["stack"], *p["highlights"], *p.get("signals", {}).get("languages", [])])
        chunks.append(t)
        for s in find_skills(t):
            sources.setdefault(s, []).append(p["title"])
    for e in content.get("experience", []):
        t = " ".join([e["role"], *e["highlights"]])
        chunks.append(t)
        for s in find_skills(t):
            sources.setdefault(s, []).append(e["company"])
    for g in content.get("skills", []):
        t = ", ".join(g["items"])
        chunks.append(t)
        for s in find_skills(t):
            sources.setdefault(s, []).append("Profile skills")
    return "\n".join(chunks), {k: list(dict.fromkeys(v))[:4] for k, v in sources.items()}


def match(jd: str, resume: dict, content: dict) -> dict:
    weights = _weights(jd)
    on_resume = find_skills(_resume_text(resume))
    evidence_txt, sources = _evidence_text(content)
    in_evidence = find_skills(evidence_txt)
    matched, provable, missing = [], [], []
    for skill, w in sorted(weights.items(), key=lambda kv: -kv[1]):
        item = {"skill": skill, "weight": w}
        if skill in on_resume:
            matched.append(item)
        elif skill in in_evidence:
            provable.append({**item, "from": sources.get(skill, [])})
        else:
            missing.append(item)
    total = sum(weights.values()) or 1
    score = round(100 * sum(i["weight"] for i in matched) / total)
    potential = round(100 * sum(i["weight"] for i in [*matched, *provable]) / total)
    years = sorted({int(m) for m in re.findall(r"(\d{1,2})\+?\s*(?:years|yrs)", jd, re.I) if 0 < int(m) < 30})
    notes = []
    if not weights:
        notes.append("No known technical skills found in this job description. The score isn't meaningful here.")
    if years:
        notes.append(f"Mentions {', '.join(map(str, years))}+ years of experience: check this against your timeline honestly.")
    if provable:
        notes.append(f"You can honestly raise your match to {potential}% by surfacing skills you already have proof for.")
    return {"score": score, "potential": potential, "matched": matched, "provable": provable, "missing": missing,
            "notes": notes, "jdSkills": len(weights)}
