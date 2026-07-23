"""
Phase 6: Document Q&A over the embeddings built back in Phase 4.

This is the payoff for two decisions made earlier:
  - Phase 4 tied every chunk to a specific document_id (not a shared pool),
    so retrieval here can filter to ONE contract and never leak chunks
    from a different one into the answer.
  - Phase 4 chose fastembed / bge-small-en-v1.5 up front, so the SAME
    model is used to embed the question here - a question embedded with
    a different model wouldn't land in the same vector space as the
    chunks it's being compared against.
"""

from typing import List

from sqlalchemy.orm import Session

from .embeddings import embed_texts
from .models import DocumentChunk

# How many chunks to hand the model as context. Small enough to keep the
# prompt focused (irrelevant chunks dilute the model's attention and can
# actually make answers worse, not just slower), large enough to usually
# cover one full clause even if it straddles a chunk boundary.
TOP_K_CHUNKS = 4


def find_relevant_chunks(db: Session, document_id: int, question: str) -> List[DocumentChunk]:
    """
    Embeds the question, then asks Postgres/pgvector for the chunks whose
    embeddings are closest to it - restricted to this one document_id.
    cosine_distance is SMALLER for more similar vectors, so we order
    ascending and take the top K.
    """
    question_vector = embed_texts([question])[0]

    return (
        db.query(DocumentChunk)
        .filter(DocumentChunk.document_id == document_id)
        .order_by(DocumentChunk.embedding.cosine_distance(question_vector))
        .limit(TOP_K_CHUNKS)
        .all()
    )


def build_qa_prompt() -> str:
    return (
        "You are a legal document assistant answering a question about "
        "ONE specific contract, for someone WITHOUT a legal background. "
        "You will be given a question, followed by several excerpts "
        "pulled from that contract. Answer using ONLY information in "
        "those excerpts - do not use outside knowledge or assume "
        "standard/typical contract terms that aren't actually shown. "
        "If the excerpts don't contain enough information to answer, say "
        "so plainly rather than guessing. Write in plain, simple "
        "language, like you're explaining it to a friend."
    )


def build_qa_user_message(question: str, chunks: List[DocumentChunk]) -> str:
    excerpts = "\n\n".join(
        f"Excerpt {index + 1}:\n{chunk.chunk_text}" for index, chunk in enumerate(chunks)
    )
    return f"Question: {question}\n\nContract excerpts:\n\n{excerpts}"


def stream_answer(groq_client, question: str, chunks: List[DocumentChunk]):
    """
    Same generation step as answer_question() below, but YIELDS pieces of
    the answer as Groq generates them, instead of waiting for the whole
    response and returning it all at once. stream=True changes the return
    value from one completed response object into an iterator of small
    "delta" pieces - each one is a fragment of text, arriving as the
    model generates it, rather than after it finishes.
    """
    completion_stream = groq_client.chat.completions.create(
        model="openai/gpt-oss-120b",
        messages=[
            {"role": "system", "content": build_qa_prompt()},
            {"role": "user", "content": build_qa_user_message(question, chunks)},
        ],
        stream=True,
    )

    for chunk in completion_stream:
        # Not every streamed chunk carries new text - some are just
        # metadata (e.g. the final one signaling completion). Skip
        # anything without actual text to add.
        delta = chunk.choices[0].delta.content
        if delta:
            yield delta


def answer_question(groq_client, db: Session, document_id: int, question: str) -> tuple[str, List[DocumentChunk]]:
    """
    Runs the full retrieval + generation step and returns (answer, chunks
    used) - the chunks are returned too so the caller/frontend can show
    the user which parts of the contract the answer came from.
    """
    relevant_chunks = find_relevant_chunks(db, document_id, question)

    if not relevant_chunks:
        # A document with zero chunks shouldn't normally happen (Phase 4
        # embeds every document at analyze-time), but guard against it
        # rather than sending an empty-context prompt to the model.
        return (
            "This document doesn't have any indexed content to search yet.",
            [],
        )

    completion = groq_client.chat.completions.create(
        model="openai/gpt-oss-120b",
        messages=[
            {"role": "system", "content": build_qa_prompt()},
            {"role": "user", "content": build_qa_user_message(question, relevant_chunks)},
        ],
    )

    answer_text = completion.choices[0].message.content
    return answer_text, relevant_chunks