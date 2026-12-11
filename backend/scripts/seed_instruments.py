"""
Seed default NSE instruments and indices into Firestore.
Safe to re-run (idempotent).

Usage:
  python scripts/seed_instruments.py
"""

import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.security import init_firebase_app  # noqa: E402
from app.repositories.instruments_repo import upsert_instrument_seed  # noqa: E402

DEFAULT_INSTRUMENTS = [
    ("RELIANCE", "Reliance Industries Ltd", "NSE", "equity", "Energy & Telecom"),
    ("BHARTIARTL", "Bharti Airtel Ltd", "NSE", "equity", "Energy & Telecom"),
    ("TCS", "Tata Consultancy Services Ltd", "NSE", "equity", "IT Services"),
    ("INFY", "Infosys Ltd", "NSE", "equity", "IT Services"),
    ("WIPRO", "Wipro Ltd", "NSE", "equity", "IT Services"),
    ("HDFCBANK", "HDFC Bank Ltd", "NSE", "equity", "Banking"),
    ("ICICIBANK", "ICICI Bank Ltd", "NSE", "equity", "Banking"),
    ("SBIN", "State Bank of India", "NSE", "equity", "Banking"),
    ("KOTAKBANK", "Kotak Mahindra Bank Ltd", "NSE", "equity", "Banking"),
    ("ITC", "ITC Ltd", "NSE", "equity", "Consumer Staples"),
    ("HINDUNILVR", "Hindustan Unilever Ltd", "NSE", "equity", "Consumer Staples"),
    ("LT", "Larsen & Toubro Ltd", "NSE", "equity", "Infrastructure & Engineering"),
    ("NIFTY 50", "NIFTY 50 Benchmark Index", "NSE", "index", "Broad Market"),
    ("NIFTY BANK", "NIFTY Bank Sector Index", "NSE", "sector_index", "Banking"),
    ("NIFTY IT", "NIFTY IT Sector Index", "NSE", "sector_index", "IT Services"),
]


def seed_all() -> int:
    init_firebase_app()
    created_count = 0
    for symbol, name, exchange, inst_type, sector in DEFAULT_INSTRUMENTS:
        _, created = upsert_instrument_seed(
            symbol=symbol,
            name=name,
            exchange=exchange,
            instrument_type=inst_type,
            sector=sector,
        )
        if created:
            created_count += 1
    return created_count


if __name__ == "__main__":
    n = seed_all()
    print(f"Seeded {n} new instruments (total catalog: {len(DEFAULT_INSTRUMENTS)}).")
