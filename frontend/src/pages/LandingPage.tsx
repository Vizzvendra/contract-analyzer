import { Link } from "react-router-dom";
import { Scale, FileText, ShieldAlert, MessageCircleQuestion, Lock } from "lucide-react";

const FEATURES = [
  {
    icon: FileText,
    title: "Plain-language summaries",
    description:
      "Upload any contract PDF and get it explained the way a friend would, not a lawyer.",
  },
  {
    icon: ShieldAlert,
    title: "Risk detection",
    description:
      "Automatically flags one-sided clauses, unusual terms, and hidden penalties before you sign.",
  },
  {
    icon: MessageCircleQuestion,
    title: "Ask it anything",
    description:
      "Ask specific questions about a document and get answers grounded only in that contract's text.",
  },
  {
    icon: Lock,
    title: "Private by default",
    description:
      "Your documents are tied to your account only - no one else can see or query them.",
  },
];

export function LandingPage() {
  return (
    <div className="min-h-screen bg-ink text-ink-text">
      {/* Minimal header - not the app navbar, since there's no session yet */}
      <header className="mx-auto flex max-w-5xl items-center justify-between px-4 py-5">
        <div className="flex items-center gap-2">
          <Scale size={20} className="text-accent" />
          <span className="font-display text-lg font-medium tracking-tight">
            Contract Analyzer
          </span>
        </div>
        <Link
          to="/login"
          className="rounded-full border border-panel-border px-4 py-1.5 text-sm text-muted transition-colors hover:border-accent-dim hover:text-ink-text"
        >
          Log In
        </Link>
      </header>

      {/* Hero */}
      <section className="mx-auto flex max-w-3xl flex-col items-center gap-5 px-4 pb-16 pt-12 text-center sm:pt-20">
        <h1 className="font-display text-4xl font-medium tracking-tight sm:text-5xl">
          Understand any contract
          <br />
          before you sign it
        </h1>
        <p className="max-w-xl text-base text-muted sm:text-lg">
          Upload a contract and get a plain-language summary, risky clauses
          flagged automatically, and a document that answers your questions -
          no legal background required.
        </p>
        <Link
          to="/login?mode=signup"
          className="mt-2 rounded-full bg-accent px-6 py-3 text-sm font-medium text-ink transition-opacity hover:opacity-90"
        >
          Get Started Free
        </Link>
      </section>

      {/* Feature grid */}
      <section className="mx-auto max-w-5xl px-4 pb-20">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map(({ icon: Icon, title, description }) => (
            <div
              key={title}
              className="flex flex-col gap-3 rounded-2xl border border-panel-border bg-panel px-5 py-6"
            >
              <Icon size={22} className="text-accent" />
              <h3 className="font-display text-base font-medium">{title}</h3>
              <p className="text-sm leading-relaxed text-muted">{description}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
