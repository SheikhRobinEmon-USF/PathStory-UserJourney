"""Tenant-scoped dashboard tokens and role checks."""

import hmac
from datetime import timedelta

import jwt
from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field

from .db import utc_now

ISSUER = "pathstory"
AUDIENCE = "pathstory-dashboard"
RANK = {"viewer": 0, "analyst": 1, "admin": 2}


class Login(BaseModel):
    model_config = ConfigDict(extra="forbid")
    username: str = Field(min_length=1, max_length=64, pattern=r"^[a-zA-Z0-9_-]+$")
    password: str = Field(min_length=1, max_length=128)


def issue(settings, login):
    account = settings.accounts.get(login.username)
    expected = account["password"] if account else "invalid-account-credential-placeholder"
    equal = hmac.compare_digest(login.password.encode(), expected.encode())
    if not account or not equal or account["role"] not in RANK:
        raise HTTPException(401, "Invalid credentials")
    now = utc_now()
    claims = {
        "sub": login.username,
        "tenant": account["tenant"],
        "role": account["role"],
        "iss": ISSUER,
        "aud": AUDIENCE,
        "iat": now,
        "exp": now + timedelta(hours=2),
    }
    return {
        "access_token": jwt.encode(claims, settings.signing_key, algorithm="HS256"),
        "role": claims["role"],
        "expires_in": 7200,
    }


def authorize(request, settings, role="viewer"):
    header = request.headers.get("Authorization", "")
    if not header.startswith("Bearer ") or len(header) > 4096:
        raise HTTPException(401, "Dashboard credentials required", headers={"WWW-Authenticate": "Bearer"})
    try:
        claims = jwt.decode(
            header[7:],
            settings.signing_key,
            algorithms=["HS256"],
            issuer=ISSUER,
            audience=AUDIENCE,
            options={"require": ["exp", "iat", "sub"]},
        )
    except jwt.InvalidTokenError as exc:
        raise HTTPException(401, "Invalid or expired dashboard session") from exc
    account = settings.accounts.get(claims["sub"])
    if not account or account["role"] != claims.get("role") or account["tenant"] != claims.get("tenant"):
        raise HTTPException(401, "Dashboard session is no longer valid")
    if RANK.get(claims["role"], -1) < RANK[role]:
        raise HTTPException(403, "This action requires a higher dashboard role")
    return claims
