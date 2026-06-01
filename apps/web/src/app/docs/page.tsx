import Link from "next/link";

const docs = [
  {
    title: "Product Design",
    href: "/docs/design.md",
    description: "Dashboard surfaces, product language, and mock boundaries for the MVP.",
  },
  {
    title: "Architecture",
    href: "/docs/architecture.md",
    description: "Next.js, risk-service, SDK, config, contracts, and Arc Testnet boundaries.",
  },
  {
    title: "Protocol",
    href: "/docs/protocol.md",
    description: "Receivable lifecycle, financing lifecycle, signed risk reports, and repayment invariants.",
  },
];

export default function DocsPage() {
  return (
    <main className="docs-page">
      <section className="section">
        <div className="section-inner">
          <Link className="text-link" href="/">
            Back to workspace
          </Link>
          <p className="eyebrow docs-eyebrow">ArCred docs</p>
          <h1 className="docs-title">MVP references for receivable-backed agent credit.</h1>
          <div className="docs-list">
            {docs.map((doc) => (
              <article className="docs-item" key={doc.title}>
                <div>
                  <h2>{doc.title}</h2>
                  <p className="muted">{doc.description}</p>
                </div>
                <code>{doc.href}</code>
              </article>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
