import type { GitHubSnapshot } from "../content/types";
import { SectionHeader } from "./SectionHeader";

/** Stats + contribution graph from the owner's GitHub. Numbers come from the server's last sync, so they
 *  can't be typed in by hand; the "as of" date says how fresh they are. */
export function GitHubSection({ gh, num }: { gh: GitHubSnapshot | null | undefined; num: string }) {
  if (!gh) return null;
  const year = gh.since ? gh.since.slice(0, 4) : "";
  const stats: [string, string][] = [
    ...(gh.contributions ? [["Contributions, last year", gh.contributions.total.toLocaleString()] as [string, string]] : []),
    ["Public repos", gh.publicRepos.toLocaleString()],
    ["Stars on own repos", gh.stars.toLocaleString()],
    ...(year ? [["On GitHub since", year] as [string, string]] : []),
  ];
  return (
    <section className="section" id="github">
      <SectionHeader num={`${num} // GITHUB`} title="The commit log" tagline={gh.bio || "Pulled from GitHub, not typed in."} />
      <div className="stack-grid gh-stats">
        {stats.map(([k, v]) => (
          <div className="stack-cell" key={k} data-reveal>
            <h3 className="label">// {k}</h3>
            <p className="gh-num">{v}</p>
          </div>
        ))}
      </div>
      {gh.contributions && gh.contributions.days.length > 0 && <Calendar c={gh.contributions} />}
      <div className="gh-foot">
        {gh.topLanguages.length > 0 && <ul className="chip-row">{gh.topLanguages.map((l) => <li className="chip" key={l}>{l}</li>)}</ul>}
        <a className="text-link" href={gh.url} target="_blank" rel="noopener noreferrer">github.com/{gh.login} ↗</a>
      </div>
      {gh.updatedAt && <p className="gh-asof label">// synced {gh.updatedAt.slice(0, 10)}</p>}
    </section>
  );
}

function Calendar({ c }: { c: NonNullable<GitHubSnapshot["contributions"]> }) {
  // GitHub's grid: columns are weeks (Sun→Sat). Pad the front so day 0 lands on its weekday.
  const startDow = c.start ? new Date(c.start + "T00:00:00Z").getUTCDay() : 0;
  const cells = [...Array(startDow).fill(-1), ...c.days];
  const weeks = Math.ceil(cells.length / 7);
  const max = Math.max(1, ...c.days);
  // quartiles of the user's own activity, like GitHub does, so a quiet year still shows shape
  const level = (n: number) => (n <= 0 ? 0 : n >= max * 0.75 ? 4 : n >= max * 0.5 ? 3 : n >= max * 0.25 ? 2 : 1);
  const size = 11, gap = 3;
  return (
    <figure className="gh-cal" data-reveal>
      <svg viewBox={`0 0 ${weeks * (size + gap)} ${7 * (size + gap)}`} role="img"
           aria-label={`${c.total} contributions in the last year`} preserveAspectRatio="xMinYMin meet">
        {cells.map((n, i) => n < 0 ? null : (
          <rect key={i} x={Math.floor(i / 7) * (size + gap)} y={(i % 7) * (size + gap)} width={size} height={size} rx={2}
                className={`l${level(n)}`}><title>{n} on day {i - startDow + 1}</title></rect>
        ))}
      </svg>
      <figcaption className="label">// {c.total.toLocaleString()} contributions in the last year</figcaption>
    </figure>
  );
}
