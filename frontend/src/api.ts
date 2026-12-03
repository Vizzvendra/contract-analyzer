// Render supplies the backend's bare hostname (no scheme) when this is
// wired up between services in render.yaml, and pasted-in URLs often carry
// a trailing slash - both would produce broken request URLs, so the value
// is normalized once here instead of at every call site.
function resolveBackendUrl(): string {
  const raw = (import.meta.env.VITE_BACKEND_URL || "").trim();
  if (!raw) return "http://localhost:8000";
  const withScheme = raw.includes("://") ? raw : `https://${raw}`;
  return withScheme.replace(/\/+$/, "");
}

const BACKEND_URL = resolveBackendUrl();

// --- Token storage ---
// This is a real app running in your own browser (not an in-chat preview),
// so localStorage is the correct, standard choice here - it's what lets
// you refresh the page or close the tab without being logged out every
// time. The key is namespaced so it won't collide with other local
// projects you might run on the same port during development.
const TOKEN_STORAGE_KEY = "contract_analyzer_token";

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

function setToken(token: string): void {
  localStorage.setItem(TOKEN_STORAGE_KEY, token);
}

export function clearToken(): void {
  localStorage.removeItem(TOKEN_STORAGE_KEY);
}

// A distinct error type (rather than a plain Error) lets callers tell
// "the server said no, you're not logged in" apart from every other kind
// of failure (network error, validation error, etc.) using
// `err instanceof UnauthorizedError` - App.tsx uses this to know when to
// drop back to the login screen versus just showing an error message.
export class UnauthorizedError extends Error {
  constructor() {
    super("Your session has expired. Please log in again.");
    this.name = "UnauthorizedError";
  }
}

/**
 * Wraps fetch() for every route that requires login: attaches the
 * Authorization header automatically, and converts a 401 response into
 * an UnauthorizedError before the caller ever has to check status codes
 * itself. Every authenticated call in this file goes through this
 * instead of raw fetch() - one place to get the auth mechanics right.
 */
async function authenticatedFetch(url: string, options: RequestInit = {}): Promise<Response> {
  const token = getToken();

  const response = await fetch(url, {
    ...options,
    headers: {
      ...options.headers,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });

  if (response.status === 401) {
    clearToken();
    throw new UnauthorizedError();
  }

  return response;
}

async function throwIfNotOk(response: Response): Promise<void> {
  if (!response.ok) {
    const errorBody = await response.json().catch(() => null);
    throw new Error(errorBody?.detail || `Request failed: ${response.status}`);
  }
}

// --- Auth ---

export interface TokenResponse {
  access_token: string;
  token_type: string;
}

export interface UserInfo {
  id: number;
  email: string;
}

export async function signup(email: string, password: string): Promise<void> {
  const response = await fetch(`${BACKEND_URL}/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  await throwIfNotOk(response);
  const data: TokenResponse = await response.json();
  setToken(data.access_token);
}

export async function login(email: string, password: string): Promise<void> {
  const response = await fetch(`${BACKEND_URL}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  await throwIfNotOk(response);
  const data: TokenResponse = await response.json();
  setToken(data.access_token);
}

export function logout(): void {
  clearToken();
}

export async function fetchCurrentUser(): Promise<UserInfo> {
  const response = await authenticatedFetch(`${BACKEND_URL}/auth/me`);
  await throwIfNotOk(response);
  return response.json();
}

// --- Documents (all require login) ---

export interface SummaryResponse {
  id: number;
  summary: string;
  character_count: number;
  was_truncated: boolean;
  was_ocr: boolean;
}

export interface RiskFlag {
  id: number;
  clause_text: string;
  category: string;
  risk_level: "high" | "medium" | "low";
  explanation: string;
}

export interface DocumentListItem {
  id: number;
  filename: string;
  character_count: number;
  was_truncated: boolean;
  created_at: string;
}

export interface DocumentDetail extends DocumentListItem {
  summary: string;
  was_ocr: boolean;
}

export async function fetchDocuments(): Promise<DocumentListItem[]> {
  const response = await authenticatedFetch(`${BACKEND_URL}/documents`);
  await throwIfNotOk(response);
  return response.json();
}

export async function fetchDocument(id: number): Promise<DocumentDetail> {
  const response = await authenticatedFetch(`${BACKEND_URL}/documents/${id}`);
  await throwIfNotOk(response);
  return response.json();
}

export async function analyzeDocumentRisks(id: number): Promise<RiskFlag[]> {
  const response = await authenticatedFetch(`${BACKEND_URL}/documents/${id}/risks/analyze`, {
    method: "POST",
  });
  await throwIfNotOk(response);
  return response.json();
}

export interface SourceExcerpt {
  chunk_text: string;
}

// The three kinds of messages the backend's streaming /ask route sends,
// one per line, as they happen: sources first, then many small text
// pieces as the model generates them, then one final "done" marker.
// (An "error" event can also arrive if generation fails partway through.)
export type StreamEvent =
  | { type: "sources"; sources: SourceExcerpt[] }
  | { type: "token"; text: string }
  | { type: "done" }
  | { type: "error"; detail: string };

/**
 * Calls the streaming /ask route and invokes onEvent for every message
 * as it arrives, instead of returning one final value. This is why the
 * function itself resolves to nothing (Promise<void>) - the actual
 * "results" come through the callback in real time, not the return value.
 */
export async function streamAnswer(
  id: number,
  question: string,
  onEvent: (event: StreamEvent) => void
): Promise<void> {
  const response = await authenticatedFetch(`${BACKEND_URL}/documents/${id}/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question }),
  });
  await throwIfNotOk(response);

  if (!response.body) {
    throw new Error("Streaming responses aren't supported in this browser.");
  }

  // getReader() gives raw access to the response as it arrives over the
  // network, in small unpredictable chunks - NOT necessarily one per
  // line. reader.read() might hand back half a JSON line, or several
  // lines glued together, depending on network timing. The buffer below
  // exists specifically to handle that: we accumulate text and only
  // process it once we can see a complete line (a "\n").
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split("\n");
    // The last entry might be an incomplete line (the chunk boundary cut
    // it off mid-way) - keep it in the buffer for the next read instead
    // of trying to parse a half-finished line.
    buffer = lines.pop() ?? "";

    for (const line of lines) {
      if (!line.trim()) continue;
      onEvent(JSON.parse(line) as StreamEvent);
    }
  }
}

export async function analyzeContract(file: File): Promise<SummaryResponse> {
  const formData = new FormData();
  formData.append("file", file);

  // Deliberately NOT setting Content-Type here - the browser sets the
  // correct multipart header (including its boundary marker) automatically
  // when the body is a FormData object. authenticatedFetch only adds the
  // Authorization header on top of that, same as every other call.
  const response = await authenticatedFetch(`${BACKEND_URL}/analyze`, {
    method: "POST",
    body: formData,
  });
  await throwIfNotOk(response);
  return response.json();
}