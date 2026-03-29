"""
Prism Engine — Persistent Session Store (SQLite)
Uses aiosqlite for asynchronous database interaction.
"""
import os
import json
import uuid
import aiosqlite
import logging
from datetime import datetime, timedelta
from typing import Optional, Dict, Any, List, Union

logger = logging.getLogger("prism.store")

DB_PATH = os.getenv("DB_PATH", "prism_engine.db")
SESSION_TTL_HOURS = 4

async def init_db():
    """Initialize the SQLite database schema."""
    async with aiosqlite.connect(DB_PATH) as db:
        await db.execute("""
            CREATE TABLE IF NOT EXISTS sessions (
                session_id TEXT PRIMARY KEY,
                roll_no TEXT NOT NULL,
                domain TEXT NOT NULL,
                stage TEXT NOT NULL,
                resume_score REAL,
                resume_breakdown TEXT,
                aptitude_score REAL,
                aptitude_breakdown TEXT,
                technical_score REAL,
                technical_breakdown TEXT,
                interview_score REAL,
                interview_room TEXT,
                interview_breakdown TEXT,
                prism_score REAL,
                grade TEXT,
                report TEXT,
                malpractice_events TEXT,
                integrity_score INTEGER DEFAULT 100,
                disqualified INTEGER DEFAULT 0,
                created_at TEXT NOT NULL,
                expires_at TEXT NOT NULL,
                completed_at TEXT
            )
        """)

        # Migrate existing databases: add columns that may be missing
        migrations = [
            "ALTER TABLE sessions ADD COLUMN aptitude_breakdown TEXT",
            "ALTER TABLE sessions ADD COLUMN technical_score REAL",
            "ALTER TABLE sessions ADD COLUMN technical_breakdown TEXT",
            "ALTER TABLE sessions ADD COLUMN interview_room TEXT",
            "ALTER TABLE sessions ADD COLUMN interview_breakdown TEXT",
        ]
        for migration in migrations:
            try:
                await db.execute(migration)
            except Exception:
                pass  # Column already exists — safe to ignore

        await db.commit()
    logger.info(f"Database initialized at {DB_PATH}")


async def create_session(roll_no: str, domain: str) -> str:
    """Create a new assessment session and return its session_id."""
    session_id = str(uuid.uuid4())
    now = datetime.utcnow()
    expires_at = now + timedelta(hours=SESSION_TTL_HOURS)
    
    async with aiosqlite.connect(DB_PATH) as db:
        await db.execute(
            "INSERT INTO sessions (session_id, roll_no, domain, stage, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)",
            (session_id, roll_no, domain, "resume", now.isoformat(), expires_at.isoformat())
        )
        await db.commit()
    return session_id

async def get_session(session_id: str) -> Optional[Dict[str, Any]]:
    """Retrieve a session by ID. Returns None if not found or expired."""
    async with aiosqlite.connect(DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        async with db.execute("SELECT * FROM sessions WHERE session_id = ?", (session_id,)) as cursor:
            row = await cursor.fetchone()
            if not row:
                return None
            
            # Convert row to dict and parse JSON fields
            session = dict(row)
            
            # Check expiry
            if datetime.utcnow() > datetime.fromisoformat(session["expires_at"]):
                await db.execute("DELETE FROM sessions WHERE session_id = ?", (session_id,))
                await db.commit()
                return None
            
            # Parse JSON fields
            json_fields = ["resume_breakdown", "aptitude_breakdown", "technical_breakdown", "interview_breakdown", "grade", "report", "malpractice_events"]
            for field in json_fields:
                val = session.get(field)
                if val:
                    try:
                        session[field] = json.loads(val)
                    except (json.JSONDecodeError, TypeError):
                        session[field] = [] if field == "malpractice_events" else None
                else:
                    session[field] = [] if field == "malpractice_events" else None
            
            # Convert ints back to bools where applicable
            session["disqualified"] = bool(session.get("disqualified", 0))
            return session

async def update_session(session_id: str, **kwargs: Any) -> bool:
    """Update fields in an existing session. Returns False if session not found."""
    if not kwargs:
        return True
    
    # Prepare update query
    fields = []
    values = []
    for k, v in kwargs.items():
        fields.append(f"{k} = ?")
        if isinstance(v, (dict, list)):
            values.append(json.dumps(v))
        elif isinstance(v, bool):
            values.append(1 if v else 0)
        else:
            values.append(v)
    
    values.append(session_id)
    query = f"UPDATE sessions SET {', '.join(fields)} WHERE session_id = ?"
    
    async with aiosqlite.connect(DB_PATH) as db:
        async with db.execute(query, tuple(values)) as cursor:
            rowcount = cursor.rowcount
            await db.commit()
            return rowcount > 0

async def delete_session(session_id: str) -> bool:
    """Remove a session from the store."""
    async with aiosqlite.connect(DB_PATH) as db:
        async with db.execute("DELETE FROM sessions WHERE session_id = ?", (session_id,)) as cursor:
            count = cursor.rowcount
        await db.commit()
        return count > 0

async def list_sessions() -> List[Dict[str, Any]]:
    """Return all sessions."""
    async with aiosqlite.connect(DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        async with db.execute("SELECT * FROM sessions ORDER BY created_at DESC") as cursor:
            rows = await cursor.fetchall()
            sessions = []
            for row in rows:
                s = dict(row)
                json_fields = ["resume_breakdown", "aptitude_breakdown", "technical_breakdown", "interview_breakdown", "grade", "report", "malpractice_events"]
                for field in json_fields:
                    if s[field]:
                        s[field] = json.loads(s[field])
                    else:
                        if field == "malpractice_events":
                            s[field] = []
                        else:
                            s[field] = None
                s["disqualified"] = bool(s["disqualified"])
                sessions.append(s)
            return sessions
