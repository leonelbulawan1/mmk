"""Error reporting (optional): set SENTRY_DSN to send server errors to Sentry.

Diaries are private, so nothing personal is sent: no request bodies (entries, letters, questions),
no cookies or Authorization headers, no local variables, no user details. Errors still carry the
route, the exception type and the stack trace, which is what is needed to fix them.
Without SENTRY_DSN (or without the sentry-sdk package) this does nothing.
"""
from __future__ import annotations

import os
import sys

_enabled = False


def _scrub(event, _hint):
    req = event.get("request") or {}
    for k in ("data", "cookies", "query_string"):
        req.pop(k, None)
    if "headers" in req:
        req["headers"] = {k: v for k, v in req["headers"].items() if k.lower() not in ("authorization", "cookie")}
    event.pop("user", None)
    for exc in (event.get("exception") or {}).get("values", []):
        for frame in (exc.get("stacktrace") or {}).get("frames", []):
            frame.pop("vars", None)
    return event


def init() -> None:
    global _enabled
    dsn = os.getenv("SENTRY_DSN", "").strip()
    if not dsn:
        return
    try:
        import sentry_sdk
    except ImportError:
        print("[monitoring] SENTRY_DSN is set but sentry-sdk is not installed", file=sys.stderr, flush=True)
        return
    sentry_sdk.init(dsn=dsn, environment=os.getenv("SENTRY_ENVIRONMENT", "production"),
                    send_default_pii=False, include_local_variables=False, max_request_body_size="never",
                    traces_sample_rate=0.0, before_send=_scrub)
    _enabled = True


def report(exc: BaseException, where: str) -> None:
    """Log an error that was handled (so the app kept going) and send it to Sentry if enabled."""
    print(f"[{where}] {type(exc).__name__}: {exc}", file=sys.stderr, flush=True)
    if _enabled:
        import sentry_sdk

        sentry_sdk.capture_exception(exc)
