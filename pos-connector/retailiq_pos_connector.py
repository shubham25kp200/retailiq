"""
RetailIQ POS Connector (Windows / Local Billing Computer Agent)
Read-only synchronization agent that reads new bills from MySQL, PostgreSQL, or SQLite
and pushes them over HTTPS to your RetailIQ server with local offline retry queuing.
"""
import json
import os
import sqlite3
import time
import urllib.request
import urllib.error
from datetime import datetime, timezone

CONFIG_FILE = os.environ.get("RETAILIQ_CONFIG", "config.json")
QUEUE_DB = "retailiq_sync_queue.db"


def init_queue():
    conn = sqlite3.connect(QUEUE_DB)
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS sync_queue (
            transaction_id TEXT PRIMARY KEY,
            payload_json TEXT NOT NULL,
            attempts INTEGER DEFAULT 0,
            last_error TEXT,
            created_at TEXT NOT NULL
        )
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS sync_state (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        )
        """
    )
    conn.commit()
    return conn


def fetch_readonly_mysql(cfg, last_sync_ts):
    import mysql.connector  # pip install mysql-connector-python
    db = mysql.connector.connect(
        host=cfg["db_host"],
        port=cfg.get("db_port", 3306),
        user=cfg["db_user"],
        password=cfg["db_password"],
        database=cfg["db_name"],
    )
    cur = db.cursor(dictionary=True)
    cur.execute("SET SESSION TRANSACTION READ ONLY")
    query = cfg.get(
        "query",
        "SELECT transaction_id, sale_date, product_name, category, quantity, selling_price, cost_price, discount, payment_method FROM pos_sales WHERE updated_at > %s ORDER BY updated_at ASC LIMIT 200",
    )
    cur.execute(query, (last_sync_ts,))
    rows = cur.fetchall()
    cur.close()
    db.close()
    return rows


def fetch_readonly_postgres(cfg, last_sync_ts):
    import psycopg2  # pip install psycopg2-binary
    import psycopg2.extras
    db = psycopg2.connect(
        host=cfg["db_host"],
        port=cfg.get("db_port", 5432),
        user=cfg["db_user"],
        password=cfg["db_password"],
        dbname=cfg["db_name"],
        options="-c default_transaction_read_only=on",
    )
    cur = db.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
    query = cfg.get(
        "query",
        "SELECT transaction_id, sale_date, product_name, category, quantity, selling_price, cost_price, discount, payment_method FROM pos_sales WHERE updated_at > %s ORDER BY updated_at ASC LIMIT 200",
    )
    cur.execute(query, (last_sync_ts,))
    rows = [dict(r) for r in cur.fetchall()]
    cur.close()
    db.close()
    return rows


def post_batch(api_url, api_key, connection_id, records):
    payload = json.dumps({"connectionId": connection_id, "transactions": records}).encode("utf-8")
    req = urllib.request.Request(
        f"{api_url.rstrip('/')}/api/pos/webhook",
        data=payload,
        headers={
            "Content-Type": "application/json",
            "X-RetailIQ-POS-Key": api_key,
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        return json.loads(resp.read().decode("utf-8"))


def run():
    with open(CONFIG_FILE, "r", encoding="utf-8") as f:
        cfg = json.load(f)

    q_conn = init_queue()
    poll_interval = int(cfg.get("poll_interval_seconds", 15))
    print(f"[RetailIQ POS Connector] Started in READ-ONLY mode ({cfg['adapter']}). Polling every {poll_interval}s...")

    while True:
        try:
            row = q_conn.execute("SELECT value FROM sync_state WHERE key='last_sync_ts'").fetchone()
            last_sync_ts = row[0] if row else "1970-01-01T00:00:00"

            if cfg["adapter"] == "mysql":
                new_rows = fetch_readonly_mysql(cfg, last_sync_ts)
            elif cfg["adapter"] == "postgresql":
                new_rows = fetch_readonly_postgres(cfg, last_sync_ts)
            else:
                new_rows = []

            for r in new_rows:
                q_conn.execute(
                    "INSERT OR IGNORE INTO sync_queue (transaction_id, payload_json, created_at) VALUES (?, ?, ?)",
                    (str(r["transaction_id"]), json.dumps(r, default=str), datetime.now(timezone.utc).isoformat()),
                )
            q_conn.commit()

            pending = q_conn.execute("SELECT transaction_id, payload_json FROM sync_queue LIMIT 50").fetchall()
            if pending:
                batch = [json.loads(p[1]) for p in pending]
                result = post_batch(cfg["retailiq_url"], cfg["api_key"], cfg["connection_id"], batch)
                print(f"[Sync OK] Inserted={result.get('inserted', 0)} DuplicatesSkipped={result.get('duplicatesSkipped', 0)}")
                for p in pending:
                    q_conn.execute("DELETE FROM sync_queue WHERE transaction_id = ?", (p[0],))
                q_conn.execute(
                    "INSERT OR REPLACE INTO sync_state (key, value) VALUES ('last_sync_ts', ?)",
                    (datetime.now(timezone.utc).isoformat(),),
                )
                q_conn.commit()
        except Exception as exc:
            print(f"[Sync Warning] Will retry automatically: {exc}")

        time.sleep(poll_interval)


if __name__ == "__main__":
    run()
