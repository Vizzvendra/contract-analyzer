import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { FileText, AlertTriangle, History } from "lucide-react";
import { Navbar } from "../components/Navbar";
import {
  analyzeContract,
  fetchDocuments,
  UnauthorizedError,
  type DocumentListItem,
  type UserInfo,
} from "../api";

interface DashboardPageProps {
  user: UserInfo | null;
  onUnauthorized: () => void;
  onLogout: () => void;
}

export function DashboardPage({ user, onUnauthorized, onLogout }: DashboardPageProps) {
  const navigate = useNavigate();
  const [file, setFile] = useState<File | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<DocumentListItem[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);

  useEffect(() => {
    fetchDocuments()
      .then(setHistory)
      .catch((err) => {
        if (err instanceof UnauthorizedError) onUnauthorized();
      })
      .finally(() => setIsLoadingHistory(false));
  }, [onUnauthorized]);

  function handleFileSelect(event: React.ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0];
    if (!selected) return;
    setFile(selected);
    setError(null);
  }

  async function handleAnalyze() {
    if (!file) return;

    setIsAnalyzing(true);
    setError(null);

    try {
      const response = await analyzeContract(file);
      // Analysis lives on its own page now - navigate straight there
      // instead of rendering the result inline on the dashboard.
      navigate(`/documents/${response.id}`);
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      setError(err instanceof Error ? err.message : "Something went wrong.");
      setIsAnalyzing(false);
    }
  }

  return (
    <div className="min-h-screen bg-ink text-ink-text">
      <Navbar user={user} onLogout={onLogout} />

      <div className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-10">
        <div>
          <h1 className="font-display text-2xl font-medium tracking-tight">Dashboard</h1>
          <p className="text-sm text-muted">
            Upload a new contract, or revisit one you've already analyzed.
          </p>
        </div>

        {/* Upload */}
        <label className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-panel-border bg-panel px-4 py-8 text-center transition-colors hover:border-accent-dim cursor-pointer">
          <FileText size={22} className="text-accent" />
          <span className="text-sm text-muted">
            {file ? file.name : "Choose a contract PDF"}
          </span>
          <input type="file" accept=".pdf" onChange={handleFileSelect} className="hidden" />
        </label>

        <button
          onClick={handleAnalyze}
          disabled={!file || isAnalyzing}
          className="self-start rounded-full bg-accent px-5 py-2.5 text-sm font-medium text-ink transition-opacity hover:opacity-90 disabled:opacity-40"
        >
          {isAnalyzing ? "Reading the fine print..." : "Analyze Contract"}
        </button>

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-risk/40 bg-panel px-4 py-3 text-sm text-risk">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" />
            {error}
          </div>
        )}

        {/* Document list */}
        <div className="mt-4 flex flex-col gap-2 rounded-2xl border border-panel-border bg-panel px-4 py-4">
          <div className="flex items-center gap-2 text-sm text-muted">
            <History size={15} className="text-accent" />
            Your documents
          </div>

          {isLoadingHistory && (
            <p className="px-2 py-1.5 text-sm text-muted">Loading...</p>
          )}

          {!isLoadingHistory && history.length === 0 && (
            <p className="px-2 py-1.5 text-sm text-muted">
              No documents analyzed yet - upload one above to get started.
            </p>
          )}

          <div className="flex flex-col gap-1">
            {history.map((doc) => (
              <button
                key={doc.id}
                onClick={() => navigate(`/documents/${doc.id}`)}
                className="flex items-center justify-between rounded-lg px-2 py-1.5 text-left text-sm transition-colors hover:bg-ink"
              >
                <span className="truncate">{doc.filename}</span>
                <span className="shrink-0 pl-3 font-mono text-xs text-muted">
                  {new Date(doc.created_at).toLocaleDateString()}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
