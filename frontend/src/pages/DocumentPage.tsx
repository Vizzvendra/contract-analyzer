import { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { FileText, ShieldAlert, MessageCircleQuestion, AlertTriangle, ArrowLeft, ScanLine } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Navbar } from "../components/Navbar";
import { RiskPanel } from "../components/RiskPanel";
import { AskPanel } from "../components/AskPanel";
import {
  fetchDocument,
  UnauthorizedError,
  type DocumentDetail,
  type UserInfo,
} from "../api";

type TabKey = "summary" | "risks" | "ask";

const TABS: { key: TabKey; label: string; icon: typeof FileText }[] = [
  { key: "summary", label: "Summary", icon: FileText },
  { key: "risks", label: "Risk Flags", icon: ShieldAlert },
  { key: "ask", label: "Ask a Question", icon: MessageCircleQuestion },
];

interface DocumentPageProps {
  user: UserInfo | null;
  onUnauthorized: () => void;
  onLogout: () => void;
}

export function DocumentPage({ user, onUnauthorized, onLogout }: DocumentPageProps) {
  // The document's id lives in the URL itself (e.g. /documents/7) - this
  // is what makes each analysis a real, linkable page instead of
  // transient state that disappears on refresh.
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const documentId = Number(id);

  // Named documentDetail (not "document") deliberately - "document" would
  // shadow the browser's global `document` object within this component,
  // which is a common footgun even though it would technically still work.
  const [documentDetail, setDocumentDetail] = useState<DocumentDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>("summary");

  useEffect(() => {
    if (!Number.isFinite(documentId)) {
      setError("Invalid document.");
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);
    setActiveTab("summary");

    fetchDocument(documentId)
      .then(setDocumentDetail)
      .catch((err) => {
        if (err instanceof UnauthorizedError) {
          onUnauthorized();
          return;
        }
        setError("Could not load this document.");
      })
      .finally(() => setIsLoading(false));
  }, [documentId, onUnauthorized]);

  return (
    <div className="min-h-screen bg-ink text-ink-text">
      <Navbar user={user} onLogout={onLogout} />

      <div className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-10">
        <button
          onClick={() => navigate("/dashboard")}
          className="flex w-fit items-center gap-1.5 text-sm text-muted transition-colors hover:text-ink-text"
        >
          <ArrowLeft size={14} />
          Back to dashboard
        </button>

        {isLoading && <p className="text-sm text-muted">Loading document...</p>}

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-risk/40 bg-panel px-4 py-3 text-sm text-risk">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" />
            {error}
          </div>
        )}

        {documentDetail && (
          <div className="flex flex-col gap-4 rounded-2xl border border-panel-border bg-panel px-5 py-5">
            <div className="flex flex-col gap-1">
              <h1 className="truncate font-display text-lg font-medium">
                {documentDetail.filename}
              </h1>
              <p className="font-mono text-xs text-muted">
                Analyzed {new Date(documentDetail.created_at).toLocaleDateString()}
              </p>
            </div>

            <div className="flex items-center gap-2 border-b border-panel-border pb-3">
              {TABS.map(({ key, label, icon: Icon }) => (
                <button
                  key={key}
                  onClick={() => setActiveTab(key)}
                  className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                    activeTab === key
                      ? "bg-accent text-ink"
                      : "border border-panel-border text-muted hover:border-accent-dim hover:text-ink-text"
                  }`}
                >
                  <Icon size={14} className={activeTab === key ? "text-ink" : "text-accent"} />
                  {label}
                </button>
              ))}
            </div>

            {activeTab === "summary" && (
              <div className="flex flex-col gap-3">
                {documentDetail.was_ocr && (
                  <p className="flex items-start gap-2 rounded-lg bg-ink px-3 py-2 text-xs text-muted">
                    <ScanLine size={14} className="mt-0.5 shrink-0 text-accent" />
                    This document had no selectable text (likely a scan or
                    photo), so it was read using OCR. Transcription may
                    contain minor errors, especially for handwriting or
                    low-quality scans.
                  </p>
                )}
                {documentDetail.was_truncated && (
                  <p className="rounded-lg bg-ink px-3 py-2 font-mono text-xs text-muted">
                    Note: this document ({documentDetail.character_count.toLocaleString()} characters)
                    was longer than the summarizer can fully read in one pass -
                    the summary covers the beginning of the contract only.
                  </p>
                )}
                <div className="markdown-content text-sm leading-relaxed text-ink-text">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{documentDetail.summary}</ReactMarkdown>
                </div>
              </div>
            )}

            {activeTab === "risks" && (
              <RiskPanel
                key={documentDetail.id}
                documentId={documentDetail.id}
                onUnauthorized={onUnauthorized}
              />
            )}

            {activeTab === "ask" && (
              <AskPanel
                key={documentDetail.id}
                documentId={documentDetail.id}
                onUnauthorized={onUnauthorized}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
