"""
Phase 7: Authentication.

Every document route now requires a valid logged-in user (via the
get_current_user dependency from auth.py), and every document is tied to
whichever user created it. Queries filter by BOTH document id AND
user_id == current_user.id - so even guessing or enumerating another
user's document id returns a plain 404, never someone else's contract.
"""

import io
import json
import os
from datetime import datetime
from typing import List

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, UploadFile, File, Depends
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from pypdf import PdfReader
from sqlalchemy.orm import Session
from groq import Groq

from .database import engine, get_db, Base, enable_pgvector_extension
from .models import Document, DocumentChunk, DocumentRisk, User
from .chunking import chunk_text
from .embeddings import embed_texts
from .risk_analysis import analyze_risks
from .retrieval import find_relevant_chunks, stream_answer
from .ocr import ocr_pdf
from .auth import hash_password, verify_password, create_access_token, get_current_user

load_dotenv()

GROQ_API_KEY = os.getenv("GROQ_API_KEY")
if not GROQ_API_KEY:
    raise RuntimeError(
        "GROQ_API_KEY not found. Copy .env.example to .env and add your key."
    )

groq_client = Groq(api_key=GROQ_API_KEY)

enable_pgvector_extension()

Base.metadata.create_all(bind=engine)

app = FastAPI(title="Contract Analyzer - Phase 7")

allowed_origins_raw = os.getenv("ALLOWED_ORIGINS", "http://localhost:5173")


def _normalize_origin(raw: str) -> str:
    """
    CORS matching is an exact string comparison, so "example.com/" and
    "example.com" are two different things to the browser. Hosting
    dashboards hand out values in all of these shapes, so they're
    normalized here rather than trusting whatever got pasted in.
    """
    origin = raw.strip().rstrip("/")
    if origin and "://" not in origin:
        origin = f"https://{origin}"
    return origin


allowed_origins = [
    origin
    for origin in (_normalize_origin(part) for part in allowed_origins_raw.split(","))
    if origin
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)

MAX_CHARACTERS = 15000


class SummaryResponse(BaseModel):
    id: int
    summary: str
    character_count: int
    was_truncated: bool
    was_ocr: bool


class DocumentListItem(BaseModel):
    id: int
    filename: str
    character_count: int
    was_truncated: bool
    created_at: datetime

    class Config:
        from_attributes = True


class DocumentDetail(BaseModel):
    id: int
    filename: str
    summary: str
    character_count: int
    was_truncated: bool
    was_ocr: bool
    created_at: datetime

    class Config:
        from_attributes = True


class RiskFlagResponse(BaseModel):
    id: int
    clause_text: str
    category: str
    risk_level: str
    explanation: str

    class Config:
        from_attributes = True


class AskRequest(BaseModel):
    question: str


class SourceExcerpt(BaseModel):
    chunk_text: str


class AskResponse(BaseModel):
    answer: str
    sources: List[SourceExcerpt]


class SignupRequest(BaseModel):
    email: str
    password: str


class LoginRequest(BaseModel):
    email: str
    password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"


class UserResponse(BaseModel):
    id: int
    email: str

    class Config:
        from_attributes = True


def extract_text_from_pdf(file_bytes: bytes) -> str:
    reader = PdfReader(io.BytesIO(file_bytes))
    pages_text = [page.extract_text() or "" for page in reader.pages]
    return "\n".join(pages_text)


def build_summary_prompt() -> str:
    return (
        "You are a legal document assistant that explains contracts in "
        "plain, simple language for people WITHOUT a legal background. "
        "Summarize: what each party is agreeing to, key obligations, "
        "important deadlines, payment terms, and how the contract can be "
        "ended. Avoid legal jargon - write like you're explaining it to a "
        "friend who has never read a contract before. Use short "
        "paragraphs or a bulleted list, whichever is clearer."
    )


@app.post("/auth/signup", response_model=TokenResponse)
def signup(request: SignupRequest, db: Session = Depends(get_db)):
    normalized_email = request.email.strip().lower()

    existing_user = db.query(User).filter(User.email == normalized_email).first()
    if existing_user is not None:
        raise HTTPException(status_code=400, detail="An account with this email already exists.")

    if len(request.password) < 8:
        raise HTTPException(status_code=400, detail="Password must be at least 8 characters.")

    new_user = User(
        email=normalized_email,
        hashed_password=hash_password(request.password),
    )
    db.add(new_user)
    db.commit()
    db.refresh(new_user)

    token = create_access_token(new_user.id)
    return TokenResponse(access_token=token)


@app.post("/auth/login", response_model=TokenResponse)
def login(request: LoginRequest, db: Session = Depends(get_db)):
    normalized_email = request.email.strip().lower()
    user = db.query(User).filter(User.email == normalized_email).first()

    invalid_credentials = HTTPException(status_code=401, detail="Incorrect email or password.")

    if user is None:
        raise invalid_credentials
    if not verify_password(request.password, user.hashed_password):
        raise invalid_credentials

    token = create_access_token(user.id)
    return TokenResponse(access_token=token)


@app.get("/auth/me", response_model=UserResponse)
def get_me(current_user: User = Depends(get_current_user)):
    return current_user


@app.post("/analyze", response_model=SummaryResponse)
async def analyze_contract(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        file_bytes = await file.read()
        full_text = extract_text_from_pdf(file_bytes)

        was_ocr = False
        ocr_page_limited = False

        if not full_text.strip():
            # No text layer at all usually means this is a SCANNED
            # document (a photo or scan saved as PDF) rather than a
            # typed/exported one. Fall back to the vision-based OCR
            # pipeline instead of immediately giving up.
            try:
                full_text, ocr_page_limited = ocr_pdf(groq_client, file_bytes)
            except Exception as error:
                raise HTTPException(
                    status_code=500,
                    detail=f"OCR processing failed: {error}",
                )
            was_ocr = True

            if not full_text.strip():
                # Even OCR found nothing readable - a genuinely blank
                # page, an extremely low-quality scan, or a non-contract
                # image. Only NOW do we give up.
                raise HTTPException(
                    status_code=400,
                    detail=(
                        "No readable text found in this PDF, even after "
                        "attempting OCR. The document may be blank or "
                        "too low-quality to read."
                    ),
                )

        was_truncated = (len(full_text) > MAX_CHARACTERS) or ocr_page_limited
        text_to_send = full_text[:MAX_CHARACTERS]

        completion = groq_client.chat.completions.create(
            model="openai/gpt-oss-120b",
            messages=[
                {"role": "system", "content": build_summary_prompt()},
                {"role": "user", "content": text_to_send},
            ],
        )
        summary_text = completion.choices[0].message.content

        new_document = Document(
            user_id=current_user.id,
            filename=file.filename,
            full_text=full_text,
            summary=summary_text,
            character_count=len(full_text),
            was_truncated=was_truncated,
            was_ocr=was_ocr,
        )
        db.add(new_document)
        db.commit()
        db.refresh(new_document)

        chunks = chunk_text(full_text)
        vectors = embed_texts(chunks)

        for chunk_piece, vector in zip(chunks, vectors):
            db_chunk = DocumentChunk(
                document_id=new_document.id,
                chunk_text=chunk_piece,
                embedding=vector,
            )
            db.add(db_chunk)

        db.commit()

        return SummaryResponse(
            id=new_document.id,
            summary=summary_text,
            character_count=len(full_text),
            was_truncated=was_truncated,
            was_ocr=was_ocr,
        )

    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(status_code=500, detail=str(error))


@app.get("/documents", response_model=List[DocumentListItem])
def list_documents(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    documents = (
        db.query(Document)
        .filter(Document.user_id == current_user.id)
        .order_by(Document.created_at.desc())
        .all()
    )
    return documents


def get_owned_document(document_id: int, db: Session, current_user: User) -> Document:
    document = (
        db.query(Document)
        .filter(Document.id == document_id, Document.user_id == current_user.id)
        .first()
    )
    if document is None:
        raise HTTPException(status_code=404, detail="Document not found.")
    return document


@app.get("/documents/{document_id}", response_model=DocumentDetail)
def get_document(
    document_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return get_owned_document(document_id, db, current_user)


@app.post("/documents/{document_id}/risks/analyze", response_model=List[RiskFlagResponse])
def analyze_document_risks(
    document_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    document = get_owned_document(document_id, db, current_user)
    text_to_send = document.full_text[:MAX_CHARACTERS]

    try:
        risk_flags = analyze_risks(groq_client, text_to_send)
    except ValueError as error:
        raise HTTPException(status_code=502, detail=str(error))
    except Exception as error:
        raise HTTPException(status_code=500, detail=str(error))

    db.query(DocumentRisk).filter(DocumentRisk.document_id == document_id).delete()

    saved_risks = []
    for flag in risk_flags:
        db_risk = DocumentRisk(
            document_id=document_id,
            clause_text=flag.clause_text,
            category=flag.category,
            risk_level=flag.risk_level,
            explanation=flag.explanation,
        )
        db.add(db_risk)
        saved_risks.append(db_risk)

    db.commit()
    for risk in saved_risks:
        db.refresh(risk)

    return saved_risks


@app.get("/documents/{document_id}/risks", response_model=List[RiskFlagResponse])
def get_document_risks(
    document_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    get_owned_document(document_id, db, current_user)

    risks = (
        db.query(DocumentRisk)
        .filter(DocumentRisk.document_id == document_id)
        .all()
    )
    return risks


@app.post("/documents/{document_id}/ask")
def ask_document_question(
    document_id: int,
    request: AskRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Streams the answer back piece by piece instead of waiting for the
    full response, so the frontend can show text appearing progressively
    - the same feel as a real chat product.

    IMPORTANT ORDERING DETAIL: find_relevant_chunks() runs HERE, before
    the StreamingResponse is even created - not inside the generator
    below. This matters because Depends(get_db) closes the database
    session once this function returns. If we waited to query the
    database from inside the generator (which keeps running AFTER this
    function returns, as the response streams out), we'd be using an
    already-closed session. Querying up front avoids that entirely - the
    generator below only touches already-fetched Python objects and the
    Groq client, never the database.
    """
    get_owned_document(document_id, db, current_user)  # ownership check, 404s if not this user's

    if not request.question.strip():
        raise HTTPException(status_code=400, detail="Question cannot be empty.")

    relevant_chunks = find_relevant_chunks(db, document_id, request.question)

    def event_stream():
        # Sent first, immediately - the frontend can show "answered using
        # these excerpts" right away, without waiting for any generated
        # text. Each yielded line is one complete, independent JSON
        # object followed by a newline - the frontend reads the stream
        # and parses one line at a time as they arrive.
        sources_event = {
            "type": "sources",
            "sources": [{"chunk_text": chunk.chunk_text} for chunk in relevant_chunks],
        }
        yield json.dumps(sources_event) + "\n"

        if not relevant_chunks:
            fallback_event = {
                "type": "token",
                "text": "This document doesn't have any indexed content to search yet.",
            }
            yield json.dumps(fallback_event) + "\n"
            yield json.dumps({"type": "done"}) + "\n"
            return

        try:
            for text_piece in stream_answer(groq_client, request.question, relevant_chunks):
                yield json.dumps({"type": "token", "text": text_piece}) + "\n"
        except Exception as error:
            yield json.dumps({"type": "error", "detail": str(error)}) + "\n"
            return

        yield json.dumps({"type": "done"}) + "\n"

    return StreamingResponse(event_stream(), media_type="application/x-ndjson")


@app.get("/")
def health_check():
    return {"status": "ok", "message": "Contract Analyzer backend is running"}