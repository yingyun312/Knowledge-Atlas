"""Configuration and bounds for the public API."""

import math
import os
import time
from urllib.parse import urlsplit


def configured_origins() -> list[str]:
    origins = list(dict.fromkeys(
        origin.strip()
        for origin in os.getenv("CORS_ALLOW_ORIGINS", "").split(",")
        if origin.strip()
    ))
    for origin in origins:
        parsed = urlsplit(origin)
        if (
            parsed.scheme not in {"http", "https"}
            or not parsed.hostname
            or parsed.username is not None
            or "*" in origin
            or origin != f"{parsed.scheme}://{parsed.netloc}"
        ):
            raise ValueError("CORS_ALLOW_ORIGINS must contain exact HTTP(S) origins without paths")
    return origins


def positive_setting(name: str, default: int) -> int:
    try:
        value = int(os.getenv(name, str(default)))
        if value >= 1:
            return value
    except ValueError:
        pass
    raise ValueError(f"{name} must be a positive integer")


class ApiRateLimit:
    """Per-client budget in one fixed window, with bounded storage per worker."""

    def __init__(self, requests: int, window_seconds: int, max_clients: int = 4096):
        self.requests = requests
        self.window_seconds = window_seconds
        self.max_clients = max_clients
        self.counts: dict[str, int] = {}
        self.window_ends = time.monotonic() + window_seconds

    def retry_after(self, host: str) -> int | None:
        now = time.monotonic()
        if now >= self.window_ends:
            self.counts.clear()
            self.window_ends = now + self.window_seconds

        count = self.counts.get(host, 0)
        if count >= self.requests or (count == 0 and len(self.counts) >= self.max_clients):
            return max(1, math.ceil(self.window_ends - now))

        self.counts[host] = count + 1
        return None
