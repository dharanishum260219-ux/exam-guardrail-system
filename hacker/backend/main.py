"""
main.py — FastAPI application entry-point for SENTINEL.

• Registers routers (REST + WebSocket)
• Enables CORS for the Vite dev server (localhost:5173)
• Creates all DB tables on startup via the async lifespan hook
"""

from contextlib import asynccontextmanager

from fastapi import FastAPI, Depends, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

try:
    from .database import get_db
except ImportError:
    from database import get_db

try:
    from .database import Base, engine
    from .routers import resources, violations, ws
except ImportError:
    from database import Base, engine
    from routers import resources, violations, ws


# ── Lifespan: create tables on startup, dispose engine on shutdown ──
@asynccontextmanager
async def lifespan(app: FastAPI):
    """Async lifespan hook — runs once at startup and once at shutdown."""
    # Create tables (safe to call repeatedly; no-ops if tables exist)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield
    await engine.dispose()


app = FastAPI(
    title="SENTINEL — Exam Monitoring API",
    version="1.0.0",
    lifespan=lifespan,
)

# ── CORS — allow the React dev server to reach the API ──
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_origin_regex=r"https?://(localhost|127\\.0\\.0\\.1|\\d+\\.\\d+\\.\\d+\\.\\d+)(:\\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── Include routers ──
app.include_router(ws.router)
app.include_router(resources.router)
app.include_router(violations.router)


@app.get("/")
async def root():
    return {"status": "SENTINEL API is running"}


@app.get("/health")
async def health_check(db: AsyncSession = Depends(get_db)):
    """Simple health check endpoint.

    Verifies that the API is running and can access the database.
    """
    try:
        await db.execute(select(1))
        return {"status": "ok"}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
