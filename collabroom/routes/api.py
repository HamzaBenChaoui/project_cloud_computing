from datetime import datetime
import json
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from flask import Blueprint, abort, current_app, jsonify, request
from flask_login import current_user, login_required

from ..extensions import db
from ..models import ChecklistItem, Message, Room, RoomMember, User
from ..utils import normalize_text

bp = Blueprint("api", __name__, url_prefix="/api")


def _require_membership(room: Room) -> None:
    membership = RoomMember.query.filter_by(room_id=room.id, user_id=current_user.id).first()
    if not membership:
        abort(403)


def _require_president(room: Room) -> None:
    membership = RoomMember.query.filter_by(room_id=room.id, user_id=current_user.id).first()
    if not membership:
        abort(403)
    if not (current_user.id == room.owner_id or membership.role == "president" or membership.slot == 0):
        abort(403)


def _is_online(last_seen_at) -> bool:
    if not last_seen_at:
        return False
    return (datetime.utcnow() - last_seen_at).total_seconds() <= 35


def _call_groq_chat(*, api_key: str, model: str, messages: list[dict], temperature: float = 0.3, max_tokens: int = 650) -> str:
    url = "https://api.groq.com/openai/v1/chat/completions"
    payload = {
        "model": model,
        "messages": messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
    }
    body = json.dumps(payload).encode("utf-8")
    req = Request(
        url,
        data=body,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "Accept": "application/json",
            # Some Cloudflare/WAF setups may block requests without a UA.
            "User-Agent": "collabroom/1.0 (+Flask; python-urllib)",
        },
        method="POST",
    )
    try:
        with urlopen(req, timeout=25) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except HTTPError as exc:
        try:
            err = exc.read().decode("utf-8", errors="ignore")
        except Exception:
            err = ""
        raise RuntimeError(f"Groq HTTP {exc.code}: {err[:300]}") from exc
    except URLError as exc:
        raise RuntimeError("Groq unreachable") from exc

    try:
        return data["choices"][0]["message"]["content"].strip()
    except Exception as exc:
        raise RuntimeError("Groq response invalid") from exc


@bp.get("/health")
def health():
    return jsonify({"ok": True})


@bp.get("/ready")
def ready():
    return jsonify({"ready": True})


@bp.get("/rooms/<int:room_id>/messages")
@login_required
def get_messages(room_id: int):
    room = Room.query.get_or_404(room_id)
    _require_membership(room)

    after_id = request.args.get("after", type=int)

    q = (
        db.session.query(Message, User.display_name)
        .join(User, Message.user_id == User.id)
        .filter(Message.room_id == room.id)
        .order_by(Message.id.asc())
    )
    if after_id:
        q = q.filter(Message.id > after_id)

    rows = q.limit(200).all()
    return jsonify(
        {
            "messages": [
                {
                    "id": m.id,
                    "user_id": m.user_id,
                    "user_display_name": display_name,
                    "content": m.content,
                    "created_at": m.created_at.isoformat() + "Z",
                    "is_me": m.user_id == current_user.id,
                }
                for (m, display_name) in rows
            ]
        }
    )


@bp.post("/rooms/<int:room_id>/messages")
@login_required
def post_message(room_id: int):
    room = Room.query.get_or_404(room_id)
    _require_membership(room)

    content = normalize_text((request.json or {}).get("content") if request.is_json else request.form.get("content"))
    if not content:
        return jsonify({"error": "empty"}), 400

    msg = Message(room_id=room.id, user_id=current_user.id, content=content)
    db.session.add(msg)
    db.session.commit()

    return jsonify({"id": msg.id})


@bp.post("/rooms/<int:room_id>/messages/clear")
@login_required
def clear_messages(room_id: int):
    room = Room.query.get_or_404(room_id)
    _require_president(room)

    deleted = db.session.query(Message).filter(Message.room_id == room.id).delete(synchronize_session=False)
    db.session.commit()
    return jsonify({"ok": True, "deleted": int(deleted or 0)})


@bp.get("/rooms/<int:room_id>/checklist")
@login_required
def get_checklist(room_id: int):
    room = Room.query.get_or_404(room_id)
    _require_membership(room)

    items = ChecklistItem.query.filter_by(room_id=room.id).order_by(ChecklistItem.id.desc()).all()
    return jsonify(
        {
            "items": [
                {
                    "id": i.id,
                    "title": i.title,
                    "done": i.done,
                }
                for i in items
            ]
        }
    )


@bp.post("/rooms/<int:room_id>/checklist")
@login_required
def add_checklist_item(room_id: int):
    room = Room.query.get_or_404(room_id)
    _require_membership(room)

    title = normalize_text((request.json or {}).get("title") if request.is_json else request.form.get("title"))
    if not title:
        return jsonify({"error": "empty"}), 400

    item = ChecklistItem(room_id=room.id, title=title, done=False)
    db.session.add(item)
    db.session.commit()
    return jsonify({"id": item.id})


@bp.post("/rooms/<int:room_id>/checklist/<int:item_id>/toggle")
@login_required
def toggle_checklist_item(room_id: int, item_id: int):
    room = Room.query.get_or_404(room_id)
    _require_membership(room)

    item = ChecklistItem.query.filter_by(room_id=room.id, id=item_id).first_or_404()
    item.done = not item.done
    db.session.commit()
    return jsonify({"ok": True, "done": item.done})


@bp.delete("/rooms/<int:room_id>/checklist/<int:item_id>")
@login_required
def delete_checklist_item(room_id: int, item_id: int):
    room = Room.query.get_or_404(room_id)
    _require_membership(room)

    item = ChecklistItem.query.filter_by(room_id=room.id, id=item_id).first_or_404()
    db.session.delete(item)
    db.session.commit()
    return jsonify({"ok": True})


@bp.post("/rooms/<int:room_id>/presence/heartbeat")
@login_required
def presence_heartbeat(room_id: int):
    room = Room.query.get_or_404(room_id)
    _require_membership(room)

    membership = RoomMember.query.filter_by(room_id=room.id, user_id=current_user.id).first_or_404()
    membership.last_seen_at = datetime.utcnow()
    db.session.commit()
    return jsonify({"ok": True, "last_seen_at": membership.last_seen_at.isoformat() + "Z"})


@bp.get("/rooms/<int:room_id>/members")
@login_required
def room_members(room_id: int):
    room = Room.query.get_or_404(room_id)
    _require_membership(room)

    members = (
        RoomMember.query.filter_by(room_id=room.id)
        .join(User, RoomMember.user_id == User.id)
        .order_by(RoomMember.slot.is_(None), RoomMember.slot.asc(), RoomMember.created_at.asc())
        .all()
    )

    return jsonify(
        {
            "members": [
                {
                    "user_id": m.user_id,
                    "display_name": m.user.display_name,
                    "initial": (m.user.display_name[:1] or "?").upper(),
                    "role": "president" if m.user_id == room.owner_id or m.role == "president" else "member",
                    "slot": m.slot,
                    "last_seen_at": (m.last_seen_at.isoformat() + "Z") if m.last_seen_at else None,
                    "is_online": _is_online(m.last_seen_at),
                    "is_me": m.user_id == current_user.id,
                }
                for m in members
            ]
        }
    )


@bp.post("/rooms/<int:room_id>/ai/ask")
@login_required
def ai_ask(room_id: int):
    room = Room.query.get_or_404(room_id)
    _require_membership(room)

    prompt = normalize_text((request.json or {}).get("prompt") if request.is_json else request.form.get("prompt"))
    if not prompt:
        return jsonify({"error": "empty"}), 400

    api_key = (current_app.config.get("GROQ_API_KEY") or "").strip()
    model = (current_app.config.get("GROQ_MODEL") or "llama3-70b-8192").strip()
    if not api_key:
        return jsonify({"error": "missing_api_key"}), 503

    rows = (
        db.session.query(Message, User.display_name)
        .join(User, Message.user_id == User.id)
        .filter(Message.room_id == room.id)
        .order_by(Message.id.desc())
        .limit(40)
        .all()
    )
    rows = rows[::-1]
    transcript_lines = [f"{name}: {m.content}" for (m, name) in rows]
    transcript = "\n".join(transcript_lines)

    sys = (
        "Tu es un assistant IA pour une room de projet. "
        "Réponds en français, de façon professionnelle et concise. "
        "Tu peux résumer, expliquer, proposer des actions et clarifier les décisions. "
        "Si une info manque, pose 1-2 questions précises."
    )
    user = (
        f"Contexte (messages récents):\n{transcript}\n\n"
        f"Utilisateur: {current_user.display_name}\n"
        f"Demande: {prompt}\n"
    )
    messages = [
        {"role": "system", "content": sys},
        {"role": "user", "content": user},
    ]

    try:
        answer = _call_groq_chat(api_key=api_key, model=model, messages=messages)
    except RuntimeError as exc:
        return jsonify({"error": "groq_failed", "detail": str(exc)}), 502

    return jsonify({"answer": answer})
