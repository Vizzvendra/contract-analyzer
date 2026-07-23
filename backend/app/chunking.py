"""
Splits a long document into smaller overlapping pieces ("chunks").
Identical logic to the knowledge assistant project - this is a genuinely
reusable piece of infrastructure, not something specific to contracts.

WHY CHUNK AT ALL?
Embeddings work better on focused pieces of text than one giant blob, and
later retrieval wants to hand the model a few focused paragraphs, not an
entire document.

WHY OVERLAP?
So an idea split across a chunk boundary isn't orphaned with no single
chunk containing the full thought.
"""

from typing import List


def chunk_text(text: str, chunk_size: int = 200, overlap: int = 40) -> List[str]:
    words = text.split()
    if not words:
        return []

    chunks = []
    start = 0

    while start < len(words):
        end = start + chunk_size
        chunk_words = words[start:end]
        chunks.append(" ".join(chunk_words))

        if end >= len(words):
            break

        start += chunk_size - overlap

    return chunks