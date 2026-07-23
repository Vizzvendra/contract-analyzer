import { useState } from "react";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import { Scale, AlertTriangle } from "lucide-react";
import { signup, login } from "../api";

interface AuthPageProps {
  onAuthenticated: () => void;
}

export function AuthPage({ onAuthenticated }: AuthPageProps) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // Lets the landing page's "Get Started" button link straight to
  // /login?mode=signup and land on the signup form already selected,
  // instead of making a new visitor click twice.
  const initialMode = searchParams.get("mode") === "signup" ? "signup" : "login";

  const [mode, setMode] = useState<"login" | "signup">(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setIsSubmitting(true);
    setError(null);

    try {
      if (mode === "signup") {
        await signup(email, password);
      } else {
        await login(email, password);
      }
      onAuthenticated();
      navigate("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setIsSubmitting(false);
    }
  }

  function toggleMode() {
    setMode((prev) => (prev === "login" ? "signup" : "login"));
    setError(null);
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-ink px-4 text-ink-text">
      <div className="flex w-full max-w-sm flex-col gap-5">
        <Link to="/" className="flex flex-col items-center gap-2 text-center">
          <Scale size={28} className="text-accent" />
          <h1 className="font-display text-2xl font-medium tracking-tight">
            Contract Analyzer
          </h1>
          <p className="text-sm text-muted">
            {mode === "login" ? "Log in to your account" : "Create an account to get started"}
          </p>
        </Link>

        <form
          onSubmit={handleSubmit}
          className="flex flex-col gap-3 rounded-2xl border border-panel-border bg-panel px-5 py-5"
        >
          <input
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="Email"
            required
            className="rounded-xl border border-panel-border bg-ink px-4 py-2.5 text-sm text-ink-text placeholder:text-muted outline-none focus:border-accent-dim"
          />
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder={mode === "signup" ? "Password (min. 8 characters)" : "Password"}
            required
            minLength={mode === "signup" ? 8 : undefined}
            className="rounded-xl border border-panel-border bg-ink px-4 py-2.5 text-sm text-ink-text placeholder:text-muted outline-none focus:border-accent-dim"
          />

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-risk/40 bg-ink px-3 py-2 text-xs text-risk">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" />
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="mt-1 rounded-full bg-accent px-5 py-2.5 text-sm font-medium text-ink transition-opacity hover:opacity-90 disabled:opacity-40"
          >
            {isSubmitting ? "Please wait..." : mode === "login" ? "Log In" : "Sign Up"}
          </button>
        </form>

        <button
          onClick={toggleMode}
          className="text-sm text-muted transition-colors hover:text-ink-text"
        >
          {mode === "login"
            ? "Don't have an account? Sign up"
            : "Already have an account? Log in"}
        </button>
      </div>
    </div>
  );
}
