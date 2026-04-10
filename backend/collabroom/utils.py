import re
import secrets

import bleach
import markdown

from .extensions import db
from .models import Room, RoomMember


def generate_invite_code(length: int = 8) -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    return "".join(secrets.choice(alphabet) for _ in range(length))


def normalize_text(value: str) -> str:
    value = (value or "").strip()
    value = re.sub(r"\s+", " ", value)
    return value


def render_markdown_safe(md_text: str) -> str:
    html = markdown.markdown(md_text or "", extensions=["extra", "sane_lists"])
    allowed_tags = bleach.sanitizer.ALLOWED_TAGS.union(
        {"p", "pre", "code", "h1", "h2", "h3", "hr", "br", "span", "div"}
    )
    allowed_attrs = {"*": ["class"]}
    return bleach.clean(html, tags=allowed_tags, attributes=allowed_attrs, strip=True)


def ensure_room_slots(room: Room) -> None:
    members = RoomMember.query.filter_by(room_id=room.id).order_by(RoomMember.created_at.asc()).all()
    changed = False

    # Ensure president slot.
    president = next((m for m in members if m.user_id == room.owner_id), None)
    if president:
        if president.role in ("owner", "member"):
            president.role = "president"
            changed = True
        if president.slot != 0:
            president.slot = 0
            changed = True

    used = {m.slot for m in members if m.slot is not None}
    for m in members:
        if m.user_id == room.owner_id:
            continue
        if m.slot is None or m.slot == 0:
            for slot in range(1, 5):
                if slot not in used:
                    m.slot = slot
                    used.add(slot)
                    changed = True
                    break

    if changed:
        db.session.commit()


def next_free_slot(room_id: int) -> int | None:
    used = {s for (s,) in db.session.query(RoomMember.slot).filter_by(room_id=room_id).all() if s is not None}
    for slot in range(1, 5):
        if slot not in used:
            return slot
    return None
