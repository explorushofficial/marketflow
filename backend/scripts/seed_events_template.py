"""
Load draft placeholder event templates into Firestore.
Templates are strictly stored as `draft` with empty `source_url` so an admin must
verify facts and add authoritative `https://` source URLs before publishing.

Usage:
  python scripts/seed_events_template.py
"""

import json
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.security import init_firebase_app  # noqa: E402
from app.models.events import EventCreateRequest  # noqa: E402
from app.repositories.events_repo import list_events  # noqa: E402
from app.services.events import create_event  # noqa: E402

TEMPLATE_FILE = Path(__file__).resolve().parent / "events_template.json"


def seed_templates() -> int:
    init_firebase_app()
    raw_items = json.loads(TEMPLATE_FILE.read_text(encoding="utf-8"))
    existing = list_events(editorial_status=None, limit=50)["items"]
    existing_titles = {str(e.get("title", "")).strip() for e in existing}

    created = 0
    for item in raw_items:
        if item["title"].strip() in existing_titles:
            continue
        req = EventCreateRequest(**item)
        create_event(req, created_by="system_template_seed")
        created += 1
    return created


if __name__ == "__main__":
    n = seed_templates()
    print(f"Loaded {n} draft event templates (must be verified and published by an admin).")
