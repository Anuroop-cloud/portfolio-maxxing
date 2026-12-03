export function SectionHeader({ num, title, tagline }: { num: string; title: string; tagline: string }) {
  return (
    <header className="section-header" data-reveal>
      <div className="section-header-left">
        <span className="section-num">{num}</span>
        <h2 className="section-title">{title}</h2>
      </div>
      <p className="section-tagline">{tagline}</p>
    </header>
  );
}
