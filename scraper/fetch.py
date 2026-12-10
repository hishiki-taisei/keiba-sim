from __future__ import annotations

import gzip
import re
import random
import time
from pathlib import Path
from urllib.parse import urlparse

import requests

UA = "Mozilla/5.0 (keiba-sim research scraper; low rate)"
BLOCK_PAUSE = 600  # seconds to leave a host alone after it refuses us twice


class Fetcher:
    """HTTP GET with a minimum interval between requests, retries and an on-disk cache.

    Every page is stored gzipped under ``cache_dir`` so the site is hit at most once per page
    and parsing can be redone offline.
    """

    def __init__(self, cache_dir: Path, interval: float = 1.2, timeout: float = 20.0):
        self.cache_dir = Path(cache_dir)
        self.interval = interval
        self.timeout = timeout
        self.session = requests.Session()
        self.session.headers["User-Agent"] = UA
        self._last = 0.0
        self.hits = 0
        self.blocked_until: dict[str, float] = {}  # host -> monotonic time the site refused us until

    def _wait(self):
        dt = time.monotonic() - self._last
        pause = self.interval + random.uniform(0, self.interval * 0.3)
        if dt < pause:
            time.sleep(pause - dt)
        self._last = time.monotonic()

    def cached(self, key: str) -> bool:
        return (self.cache_dir / f"{key}.html.gz").exists()

    def get(self, url: str, key: str, encoding: str = "euc-jp", refresh: bool = False, tries: int = 5,
            backoff: float = 60) -> str | None:
        """Return the page text, or None on 404. ``key`` is the cache path relative to cache_dir."""
        path = self.cache_dir / f"{key}.html.gz"
        if path.exists() and not refresh:
            return _decode(gzip.decompress(path.read_bytes()), encoding)
        host = urlparse(url).netloc
        if time.monotonic() < self.blocked_until.get(host, 0):
            # The site refused us a moment ago: don't knock again until the pause is over
            raise RuntimeError(f"giving up on {url} (site refusing requests)")
        refusals = 0
        for attempt in range(tries):
            self._wait()
            try:
                r = self.session.get(url, timeout=self.timeout)
            except requests.RequestException:
                time.sleep(5 * 2 ** attempt)
                continue
            self.hits += 1
            if r.status_code == 404:
                return None
            if r.status_code in (400, 403, 429):
                # The site refusing automated requests (netkeiba answers 400, or 403 from CloudFront).
                # Retrying quickly only prolongs it: one more try after a pause, then leave the host
                # alone for BLOCK_PAUSE seconds so callers fall back to cached pages or other sources.
                refusals += 1
                if refusals >= 2 or attempt + 1 == tries:
                    self.blocked_until[host] = time.monotonic() + BLOCK_PAUSE
                    break
                time.sleep(max(backoff, 20))
                continue
            if r.status_code >= 500:
                if attempt + 1 == tries:
                    break
                time.sleep(backoff * (attempt + 1))
                continue
            r.raise_for_status()
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(gzip.compress(r.content))
            return _decode(r.content, encoding)
        raise RuntimeError(f"giving up on {url}")


def _decode(raw: bytes, encoding: str) -> str:
    """Decode with the charset the page declares, falling back to ``encoding``
    (db.netkeiba moved from EUC-JP to UTF-8 in November 2026)."""
    m = re.search(rb"charset=[\"']?([A-Za-z0-9_-]+)", raw[:4096])
    if m:
        encoding = m.group(1).decode("ascii").lower()
    return raw.decode(encoding, "replace")
