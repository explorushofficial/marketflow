import contextvars
import json
import logging
import time
import uuid
from datetime import datetime, timezone
from typing import Callable

from fastapi import Request, Response
from fastapi.responses import JSONResponse

from app.core.errors import error_payload

request_id_ctx: contextvars.ContextVar[str] = contextvars.ContextVar("request_id", default="-")
user_id_ctx: contextvars.ContextVar[str] = contextvars.ContextVar("user_id", default="-")


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "request_id": request_id_ctx.get(),
            "uid": user_id_ctx.get(),
            "message": record.getMessage(),
        }
        if record.exc_info:
            payload["exc_type"] = str(record.exc_info[0].__name__) if record.exc_info[0] else "Exception"
        return json.dumps(payload, ensure_ascii=True)


def configure_logging(level_name: str = "INFO") -> logging.Logger:
    root = logging.getLogger("marketflow")
    level = getattr(logging, level_name.upper(), logging.INFO)
    root.setLevel(level)
    if not root.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(JsonFormatter())
        root.addHandler(handler)
    else:
        for handler in root.handlers:
            handler.setFormatter(JsonFormatter())
    root.propagate = False
    return root


logger = configure_logging()


async def request_logging_middleware(request: Request, call_next: Callable) -> Response:
    req_id = request.headers.get("X-Request-ID") or uuid.uuid4().hex[:12]
    token_req = request_id_ctx.set(req_id)
    token_uid = user_id_ctx.set("-")
    start = time.perf_counter()
    try:
        response = await call_next(request)
        duration_ms = round((time.perf_counter() - start) * 1000, 2)
        logger.info(
            f"{request.method} {request.url.path} -> {response.status_code} ({duration_ms}ms)"
        )
        response.headers["X-Request-ID"] = req_id
        return response
    except Exception:
        duration_ms = round((time.perf_counter() - start) * 1000, 2)
        logger.exception(f"{request.method} {request.url.path} -> 500 ({duration_ms}ms)")
        resp = JSONResponse(
            status_code=500,
            content=error_payload("INTERNAL_ERROR", "An unexpected internal error occurred.", {}),
        )
        resp.headers["X-Request-ID"] = req_id
        return resp
    finally:
        request_id_ctx.reset(token_req)
        user_id_ctx.reset(token_uid)
