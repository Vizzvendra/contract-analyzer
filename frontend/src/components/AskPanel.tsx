import { useState } from "react";
import { AlertTriangle, Send } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { streamAnswer, UnauthorizedError, type SourceExcerpt, type StreamEvent } from "../api";

interface AskExchange {
  question: string;
  answer: string;
  sources: SourceExcerpt[];
}

interface AskPanelProps {
  documentId: number;
  onUnauthorized: () => void;
}

export function AskPanel({ documentId, onUnauthorized }: AskPanelProps) {
  const [question, setQuestion] = useState("");
  const [exchanges, setExchanges] = useState<AskExchange[]>([]);
  const [isAsking, setIsAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // While a question is being answered, its text builds up here, piece
  // by piece, so it can render as a "live" bubble below the completed
  // exchanges. Once the stream finishes, this gets folded into
  // `exchanges` as a normal, permanent entry and cleared back to empty.
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [streamingAnswer, setStreamingAnswer] = useState("");
  const [streamingSources, setStreamingSources] = useState<SourceExcerpt[]>([]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || isAsking) return;

    setIsAsking(true);
    setError(null);
    setPendingQuestion(trimmed);
    setStreamingAnswer("");
    setStreamingSources([]);
    setQuestion("");

    // These two are plain local variables, NOT React state - state
    // updates are for what's shown on screen live, but by the time the
    // stream finishes we need the FINAL, complete values to save into
    // `exchanges`. Reading state right after the loop below would give
    // back stale values from whenever this function started, since
    // state updates don't apply mid-function - these locals always hold
    // the true latest values instead.
    let finalAnswer = "";
    let finalSources: SourceExcerpt[] = [];

    try {
      await streamAnswer(documentId, trimmed, (event: StreamEvent) => {
        if (event.type === "sources") {
          finalSources = event.sources;
          setStreamingSources(event.sources);
        } else if (event.type === "token") {
          finalAnswer += event.text;
          setStreamingAnswer(finalAnswer);
        } else if (event.type === "error") {
          // Thrown here propagates straight out of the streamAnswer()
          // call below, since this callback runs synchronously within
          // its read loop - it's caught by the catch block just like any
          // other failure in this function.
          throw new Error(event.detail);
        }
        // "done" needs no handling - the loop inside streamAnswer simply
        // ends right after it arrives.
      });

      setExchanges((prev) => [
        ...prev,
        { question: trimmed, answer: finalAnswer, sources: finalSources },
      ]);
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setIsAsking(false);
      setPendingQuestion(null);
      setStreamingAnswer("");
      setStreamingSources([]);
    }
  }

  function renderSources(sources: SourceExcerpt[]) {
    if (sources.length === 0) return null;
    return (
      <details className="text-xs text-muted">
        <summary className="cursor-pointer select-none hover:text-ink-text transition-colors">
          {sources.length} source excerpt{sources.length > 1 ? "s" : ""}
        </summary>
        <div className="mt-2 flex flex-col gap-2">
          {sources.map((source, index) => (
            <p key={index} className="rounded-lg border border-panel-border px-3 py-2 italic">
              &ldquo;{source.chunk_text}&rdquo;
            </p>
          ))}
        </div>
      </details>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {exchanges.length === 0 && !isAsking && (
        <p className="text-sm text-muted">
          Ask anything about this contract - answers are grounded only in
          this document's text, not general knowledge.
        </p>
      )}

      <div className="flex flex-col gap-4">
        {exchanges.map((exchange, index) => (
          <div key={index} className="flex flex-col gap-2">
            <p className="text-sm font-medium text-ink-text">{exchange.question}</p>
            <div className="markdown-content rounded-xl bg-ink px-4 py-3 text-sm leading-relaxed text-ink-text">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{exchange.answer}</ReactMarkdown>
            </div>
            {renderSources(exchange.sources)}
          </div>
        ))}

        {/* The in-progress exchange - only rendered while a question is
            actively being answered. Its sources can appear before the
            answer text is done (they arrive first in the stream), and
            the answer grows visibly as tokens keep arriving. */}
        {isAsking && pendingQuestion && (
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium text-ink-text">{pendingQuestion}</p>
            <div className="markdown-content rounded-xl bg-ink px-4 py-3 text-sm leading-relaxed text-ink-text">
              {streamingAnswer.length > 0 ? (
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{streamingAnswer}</ReactMarkdown>
              ) : (
                <span className="text-muted">Reading the contract...</span>
              )}
            </div>
            {renderSources(streamingSources)}
          </div>
        )}
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-risk/40 bg-ink px-4 py-3 text-sm text-risk">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="flex items-center gap-2">
        <input
          type="text"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder="e.g. How much notice is needed to terminate?"
          disabled={isAsking}
          className="flex-1 rounded-full border border-panel-border bg-ink px-4 py-2 text-sm text-ink-text placeholder:text-muted focus:border-accent-dim focus:outline-none disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={!question.trim() || isAsking}
          className="flex shrink-0 items-center justify-center rounded-full bg-accent p-2.5 text-ink disabled:opacity-40 hover:opacity-90 transition-opacity"
          aria-label="Ask"
        >
          <Send size={16} />
        </button>
      </form>
    </div>
  );
}
