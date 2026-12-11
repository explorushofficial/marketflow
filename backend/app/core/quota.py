import threading
from datetime import datetime, timezone


class QuotaTracker:
    """Best-effort in-process Firestore read/write counter since instance start."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.reads = 0
        self.writes = 0
        self.cache_hits = 0
        self.started_at = datetime.now(timezone.utc).isoformat()

    def record_read(self, count: int = 1) -> None:
        with self._lock:
            self.reads += count

    def record_write(self, count: int = 1) -> None:
        with self._lock:
            self.writes += count

    def record_cache_hit(self, count: int = 1) -> None:
        with self._lock:
            self.cache_hits += count

    def snapshot(self) -> dict:
        with self._lock:
            return {
                "estimated_reads": self.reads,
                "estimated_writes": self.writes,
                "price_cache_hits": self.cache_hits,
                "instance_started_at": self.started_at,
                "note": "In-process estimate since backend instance started; resets on restart.",
            }


quota_tracker = QuotaTracker()
