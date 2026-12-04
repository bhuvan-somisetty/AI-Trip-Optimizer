"""saved preferences, saved items, travel packages (with starter listings), enquiries, notifications

Revision ID: 20261204_100000
Revises: 20261126_100000
Create Date: 2026-12-04 10:00:00
"""
import json
import uuid
from datetime import date, datetime, timezone
from pathlib import Path

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "20261204_100000"
down_revision = "20261126_100000"
branch_labels = None
depends_on = None

STARTER = Path(__file__).resolve().parents[2] / "app" / "data" / "packages.json"


def upgrade() -> None:
    op.create_table(
        "user_preferences",
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("trip", sa.JSON(), nullable=False),
        sa.Column("notify", sa.JSON(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "saved_items",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id"), nullable=False, index=True),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("ref", sa.String(200), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("subtitle", sa.String(300)),
        sa.Column("link", sa.String(500)),
        sa.Column("data", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", "kind", "ref", name="uq_saved_items_user_kind_ref"),
    )
    packages = op.create_table(
        "travel_packages",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("title", sa.String(150), nullable=False),
        sa.Column("destination", sa.String(120), nullable=False),
        sa.Column("region", sa.String(80), nullable=False),
        sa.Column("place_code", sa.String(40)),
        sa.Column("category", sa.String(30), nullable=False, index=True),
        sa.Column("travel_types", sa.JSON(), nullable=False),
        sa.Column("price", sa.Numeric(12, 2), nullable=False),
        sa.Column("duration_days", sa.Integer(), nullable=False),
        sa.Column("nights", sa.Integer(), nullable=False),
        sa.Column("start_city", sa.String(80)),
        sa.Column("best_season", sa.String(120)),
        sa.Column("image_url", sa.String(500)),
        sa.Column("photo_title", sa.String(150)),
        sa.Column("summary", sa.String(400), nullable=False),
        sa.Column("highlights", sa.JSON(), nullable=False),
        sa.Column("itinerary", sa.JSON(), nullable=False),
        sa.Column("inclusions", sa.JSON(), nullable=False),
        sa.Column("exclusions", sa.JSON(), nullable=False),
        sa.Column("extra_costs", sa.String(400)),
        sa.Column("agency_name", sa.String(120), nullable=False),
        sa.Column("agency_contact", sa.String(200)),
        sa.Column("agency_url", sa.String(500)),
        sa.Column("agency_phone", sa.String(20)),
        sa.Column("agency_email", sa.String(200)),
        sa.Column("starting_points", sa.JSON(), nullable=False),
        sa.Column("group_discounts", sa.JSON(), nullable=False),
        sa.Column("features", sa.JSON(), nullable=False),
        sa.Column("source_url", sa.String(500)),
        sa.Column("source_checked", sa.Date()),
        sa.Column("status", sa.String(16), nullable=False, index=True),
        sa.Column("is_sample", sa.Boolean(), nullable=False),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "package_enquiries",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("package_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("travel_packages.id"), nullable=False, index=True),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id"), nullable=False, index=True),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("phone", sa.String(20), nullable=False),
        sa.Column("email", sa.String(200), nullable=False),
        sa.Column("travel_date", sa.Date()),
        sa.Column("travellers", sa.Integer(), nullable=False),
        sa.Column("starting_point", sa.String(80)),
        sa.Column("removed", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("added", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("estimated_total", sa.Numeric(12, 2)),
        sa.Column("message", sa.String(1000)),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "notifications",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id"), nullable=False, index=True),
        sa.Column("key", sa.String(200), nullable=False),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("body", sa.String(1000), nullable=False),
        sa.Column("link", sa.String(500)),
        sa.Column("read_at", sa.DateTime(timezone=True)),
        sa.Column("emailed_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, index=True),
        sa.UniqueConstraint("user_id", "key", name="uq_notifications_user_key"),
    )

    # Starter listings, approved. Ones without a source_url are samples (typical prices, not a real
    # agency's offer); the rest are real operator listings with where and when they were checked.
    now = datetime.now(timezone.utc)
    rows = []
    for p in json.loads(STARTER.read_text(encoding="utf-8")):
        empty = dict.fromkeys(("image_url", "extra_costs", "agency_contact", "agency_url", "agency_phone", "agency_email", "source_url"))
        row = {"id": uuid.uuid4(), **empty, "starting_points": [], "group_discounts": [], "features": [], **p}
        row["source_checked"] = date.fromisoformat(p["source_checked"]) if p.get("source_checked") else None
        rows.append({**row, "status": "APPROVED", "is_sample": not p.get("source_url"), "created_by": None, "created_at": now, "updated_at": now})
    op.bulk_insert(packages, rows)


def downgrade() -> None:
    op.drop_table("notifications")
    op.drop_table("package_enquiries")
    op.drop_table("travel_packages")
    op.drop_table("saved_items")
    op.drop_table("user_preferences")
