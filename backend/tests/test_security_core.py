import pytest

from app.core.errors import AppError
from app.core.security import InMemoryRateLimiter, _extract_bearer_token


def test_extract_bearer_token_validation():
    with pytest.raises(AppError) as missing:
        _extract_bearer_token(None)
    assert missing.value.status_code == 401
    assert missing.value.code == "UNAUTHORIZED"

    with pytest.raises(AppError) as bad_scheme:
        _extract_bearer_token("Basic abc123")
    assert bad_scheme.value.status_code == 401

    assert _extract_bearer_token("Bearer tok_123") == "tok_123"


def test_in_memory_rate_limiter_blocks_over_limit():
    limiter = InMemoryRateLimiter()
    limiter.check("write:u1", limit=2, window_seconds=60)
    limiter.check("write:u1", limit=2, window_seconds=60)
    with pytest.raises(AppError) as exc:
        limiter.check("write:u1", limit=2, window_seconds=60)
    assert exc.value.status_code == 429
    assert exc.value.code == "RATE_LIMITED"
    limiter.check("write:u2", limit=2, window_seconds=60)
