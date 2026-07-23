import { Link } from "react-router-dom";
import { Scale, LogOut } from "lucide-react";
import type { UserInfo } from "../api";

interface NavbarProps {
  user: UserInfo | null;
  onLogout: () => void;
}

export function Navbar({ user, onLogout }: NavbarProps) {
  return (
    <nav className="sticky top-0 z-10 border-b border-panel-border bg-panel/95 backdrop-blur">
      <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
        <Link to="/dashboard" className="flex items-center gap-2">
          <Scale size={20} className="text-accent" />
          <span className="font-display text-lg font-medium tracking-tight">
            Contract Analyzer
          </span>
        </Link>

        <div className="flex items-center gap-4">
          {user && (
            <span className="hidden text-sm text-muted sm:inline">{user.email}</span>
          )}
          <button
            onClick={onLogout}
            className="flex items-center gap-1.5 rounded-full border border-panel-border px-3 py-1.5 text-xs text-muted transition-colors hover:border-accent-dim hover:text-ink-text"
          >
            <LogOut size={13} />
            Log out
          </button>
        </div>
      </div>
    </nav>
  );
}
