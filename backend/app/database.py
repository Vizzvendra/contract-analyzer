"""
This file owns ONE responsibility: setting up the connection to Postgres.
No routes, no business logic - just "how do we talk to the database."
"""

import os
from dotenv import load_dotenv
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker, declarative_base

load_dotenv()

DATABASE_URL = os.getenv("DATABASE_URL")
if not DATABASE_URL:
    raise RuntimeError("DATABASE_URL not found. Check your .env file.")

# pool_pre_ping: a managed/serverless Postgres (Neon, and Render's free
# tier) closes idle connections and can suspend the whole compute. Without
# this, the first request after an idle period fails on a dead pooled
# connection instead of transparently reconnecting.
# pool_recycle: drop connections ourselves before the provider does.
engine = create_engine(
    DATABASE_URL,
    pool_pre_ping=True,
    pool_recycle=300,
)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()


def enable_pgvector_extension():
    """
    Activates pgvector for this database - must run before any table
    using the Vector column type gets created.
    """
    with engine.connect() as connection:
        connection.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        connection.commit()


def get_db():
    """
    Creates one database session per request, and guarantees it gets
    closed afterward - even if an error happens in between.
    """
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()