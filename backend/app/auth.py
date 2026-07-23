"""
Phase 7: Authentication.

Handles three things:
  1. Password hashing (never store plaintext passwords, ever)
  2. JWT creation (issuing a signed token after successful login/signup)
  3. JWT verification (the get_current_user dependency every protected
     route will use to figure out WHO is making the request)

This is deliberately a self-built email/password flow rather than an
OAuth provider (Google/GitHub sign-in) - for a resume project, this is
worth more: it shows you understand hashing, tokens, and route
protection yourself, rather than having a third-party SDK handle it.
"""

import os
from datetime import datetime, timedelta, timezone

import jwt
from dotenv import load_dotenv
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from passlib.context import CryptContext
from sqlalchemy.orm import Session

from .database import get_db
from .models import User

load_dotenv()

# Used to sign tokens - MUST be kept secret and MUST be consistent, or
# every previously issued token becomes invalid the moment it changes.
# Generate a real random value for this in your .env, e.g.:
#   python -c "import secrets; print(secrets.token_hex(32))"
JWT_SECRET_KEY = os.getenv("JWT_SECRET_KEY")
if not JWT_SECRET_KEY:
    raise RuntimeError(
        "JWT_SECRET_KEY not found. Add it to your .env file - generate one "
        "with: python -c \"import secrets; print(secrets.token_hex(32))\""
    )

JWT_ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60 * 24 * 7  # 7 days - fine for a portfolio project

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

# HTTPBearer (not OAuth2PasswordBearer) because our login endpoint takes a
# plain JSON body, not the OAuth2 password-flow's form-encoded fields.
# HTTPBearer's only job here is: "read whatever's in the Authorization:
# Bearer <token> header," nothing more.
bearer_scheme = HTTPBearer()


def hash_password(plain_password: str) -> str:
    return pwd_context.hash(plain_password)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    return pwd_context.verify(plain_password, hashed_password)


def create_access_token(user_id: int) -> str:
    """
    Builds a signed JWT whose payload just says "this is user_id X, and
    this token expires at time Y." Anyone holding this token can prove
    they're that user without sending a password on every request.
    """
    expire = datetime.now(timezone.utc) + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    payload = {"sub": str(user_id), "exp": expire}
    return jwt.encode(payload, JWT_SECRET_KEY, algorithm=JWT_ALGORITHM)


def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    """
    FastAPI dependency for any route that requires login. Decodes the
    token from the Authorization header, and returns the matching User -
    or raises 401 for anything that isn't a valid, unexpired token
    belonging to a real user. Every document route in main.py takes this
    as a parameter, which is what actually enforces "you must be logged
    in to touch any contract."
    """
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials.",
        headers={"WWW-Authenticate": "Bearer"},
    )

    try:
        payload = jwt.decode(credentials.credentials, JWT_SECRET_KEY, algorithms=[JWT_ALGORITHM])
        user_id_raw = payload.get("sub")
        if user_id_raw is None:
            raise credentials_exception
        user_id = int(user_id_raw)
    except (jwt.PyJWTError, ValueError):
        raise credentials_exception

    user = db.query(User).filter(User.id == user_id).first()
    if user is None:
        raise credentials_exception

    return user