"""
Turns text into embeddings using fastembed - identical approach to the
knowledge assistant project. We're using the lighter fastembed engine
from the START this time (rather than switching mid-project like last
time), since we already know it's the right choice for eventual
deployment on a memory-limited free host.
"""

from typing import List
from fastembed import TextEmbedding

_model = TextEmbedding(model_name="BAAI/bge-small-en-v1.5")

EMBEDDING_DIMENSIONS = 384


def embed_texts(texts: List[str]) -> List[List[float]]:
    embeddings = list(_model.embed(texts))
    return [vector.tolist() for vector in embeddings]