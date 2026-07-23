import { useState, useEffect } from "react";
import { AlertTriangle } from "lucide-react";
import { analyzeDocumentRisks, UnauthorizedError, type RiskFlag } from "../api";

const RISK_STYLES: Record<RiskFlag["risk_level"], { border: string; text: string }> = {
  high: { border: "border-risk", text: "text-risk" },
  medium: { border: "border-risk-medium", text: "text-risk-medium" },
  low: { border: "border-risk-low", text: "text-risk-low" },
};

interface RiskPanelProps {
  documentId: number;
  onUnauthorized: () => void;
}

export function RiskPanel({ documentId, onUnauthorized }: RiskPanelProps) {
  const [risks, setRisks] = useState<RiskFlag[] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setError(null);

    analyzeDocumentRisks(documentId)
      .then((flags) => {
        if (!cancelled) setRisks(flags);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof UnauthorizedError) {
          onUnauthorized();
          return;
        }
        setError(err instanceof Error ? err.message : "Something went wrong.");
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [documentId, onUnauthorized]);

  if (isLoading) {
    return <p className="text-sm text-muted">Scanning for risky clauses...</p>;
  }

  if (error) {
    return (
      <div className="flex items-start gap-2 rounded-xl border border-risk/40 bg-ink px-4 py-3 text-sm text-risk">
        <AlertTriangle size={16} className="mt-0.5 shrink-0" />
        {error}
      </div>
    );
  }

  if (risks && risks.length === 0) {
    return (
      <p className="text-sm text-muted">
        No unusual or risky clauses found in this contract.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {risks?.map((flag) => {
        const styles = RISK_STYLES[flag.risk_level];
        return (
          <div
            key={flag.id}
            className={`flex flex-col gap-1.5 rounded-xl border-l-4 bg-ink px-4 py-3 ${styles.border}`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium uppercase tracking-wide text-muted">
                {flag.category}
              </span>
              <span className={`text-xs font-semibold uppercase ${styles.text}`}>
                {flag.risk_level}
              </span>
            </div>
            <p className="text-sm italic text-ink-text/90">
              &ldquo;{flag.clause_text}&rdquo;
            </p>
            <p className="text-sm leading-relaxed text-muted">{flag.explanation}</p>
          </div>
        );
      })}
    </div>
  );
}
