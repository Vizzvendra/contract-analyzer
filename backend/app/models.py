"""
Defines the SHAPE of our data as it lives in Postgres.
"""

from sqlalchemy import Column, Integer, String, Boolean, DateTime, ForeignKey
from sqlalchemy.sql import func
from pgvector.sqlalchemy import Vector
from .database import Base
from .embeddings import EMBEDDING_DIMENSIONS


class User(Base):
    """
    Each row is one registered account. We store only the password HASH,
    never the plaintext password - hash_password() in auth.py handles
    that before a row is ever created here.
    """

    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)

    email = Column(String, unique=True, nullable=False, index=True)
    hashed_password = Column(String, nullable=False)

    created_at = Column(DateTime(timezone=True), server_default=func.now())


class Document(Base):
    """
    Each row is ONE uploaded contract - its extracted text, its summary,
    and metadata about how it was processed.

    We store full_text here (not just the summary) so the RAG pipeline
    can chunk and embed it WITHOUT needing the user to re-upload the
    file - the text is already sitting in the database once analyzed.

    Every document belongs to exactly one account via user_id. Every
    route that reads or writes a Document filters by both document id
    AND user_id == current_user.id - so even guessing or enumerating
    another user's document id returns a plain 404, never someone else's
    contract.
    """

    __tablename__ = "documents"

    id = Column(Integer, primary_key=True, index=True)

    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)

    filename = Column(String, nullable=False)
    full_text = Column(String, nullable=False)
    summary = Column(String, nullable=False)

    character_count = Column(Integer, nullable=False)
    was_truncated = Column(Boolean, nullable=False, default=False)
    # True when this document had no extractable text layer (a scanned
    # PDF) and its text came from the vision-based OCR fallback instead
    # of pypdf's normal extraction. Shown to the user so they know a
    # transcription step - which can occasionally misread a character or
    # two - was involved, rather than a direct text extraction.
    was_ocr = Column(Boolean, nullable=False, default=False)

    created_at = Column(DateTime(timezone=True), server_default=func.now())


class DocumentChunk(Base):
    """
    Each row is ONE small piece of ONE specific document, plus its
    embedding. Every chunk is tied to exactly one document_id - when we
    search for relevant chunks during Q&A, we filter to a SPECIFIC
    document, so a question about Contract A can never accidentally pull
    in chunks from Contract B.
    """

    __tablename__ = "document_chunks"

    id = Column(Integer, primary_key=True, index=True)

    document_id = Column(Integer, ForeignKey("documents.id"), nullable=False, index=True)

    chunk_text = Column(String, nullable=False)
    embedding = Column(Vector(EMBEDDING_DIMENSIONS), nullable=False)

    created_at = Column(DateTime(timezone=True), server_default=func.now())


class DocumentRisk(Base):
    """
    Each row is ONE flagged risky/unusual clause for ONE specific
    document - same isolation pattern as DocumentChunk. A contract can
    have zero rows here (nothing unusual found) or many.

    Re-running analysis DELETEs a document's old rows before inserting
    new ones, rather than appending - a re-analysis should replace the
    prior result, not pile up duplicates alongside it.
    """

    __tablename__ = "document_risks"

    id = Column(Integer, primary_key=True, index=True)

    document_id = Column(Integer, ForeignKey("documents.id"), nullable=False, index=True)

    clause_text = Column(String, nullable=False)
    category = Column(String, nullable=False)
    risk_level = Column(String, nullable=False)
    explanation = Column(String, nullable=False)

    created_at = Column(DateTime(timezone=True), server_default=func.now())