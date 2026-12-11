"""
Load curated historical event records into Firestore.
By default, events are stored as `draft` so an admin can review them in the UI.
Pass `--publish` to immediately publish events that have authoritative `source_name`
and `https://` `source_url` fields.

Usage:
  python scripts/seed_events_template.py
  python scripts/seed_events_template.py --publish
"""

import argparse
import json
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.security import init_firebase_app  # noqa: E402
from app.models.events import EventCreateRequest, EventPublishRequest  # noqa: E402
from app.repositories.events_repo import list_events  # noqa: E402
from app.services.events import create_event, publish_event  # noqa: E402

TEMPLATE_FILE = Path(__file__).resolve().parent / "events_template.json"


def seed_templates(publish: bool = False) -> tuple[int, int]:
    init_firebase_app()
    raw_items = json.loads(TEMPLATE_FILE.read_text(encoding="utf-8"))
    existing = list_events(editorial_status=None, limit=100)["items"]
    existing_by_title = {str(e.get("title", "")).strip(): e for e in existing}

    created = 0
    published = 0
    for item in raw_items:
        title = item["title"].strip()
        evt = existing_by_title.get(title)
        if evt is None:
            req = EventCreateRequest(**item)
            evt = create_event(req, created_by="system_template_seed")
            created += 1

        if publish and evt.get("editorial_status") != "published":
            source_url = str(evt.get("source_url") or "").strip()
            source_name = str(evt.get("source_name") or "").strip()
            if source_url.startswith("https://") and source_name:
                publish_event(
                    evt["id"],
                    EventPublishRequest(
                        verified_against_source=True,
                        review_note="Published via curated seed script.",
                    ),
                    reviewer_uid="system_template_seed",
                )
                published += 1

    return created, published


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Seed curated MARKETFLOW historical events.")
    parser.add_argument(
        "--publish",
        action="store_true",
        help="Publish seeded events that already have verified source_name and https:// source_url.",
    )
    args = parser.parse_args()
    created_count, published_count = seed_templates(publish=args.publish)
    if args.publish:
        print(f"Loaded {created_count} new events and published {published_count} events.")
    else:
        print(f"Loaded {created_count} draft event templates (pass --publish or verify in Admin UI).")
