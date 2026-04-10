from datetime import datetime
import json
import os
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from flask import Blueprint, abort, current_app, jsonify, request, send_file
from flask_login import current_user, login_required, login_user, logout_user
from werkzeug.utils import secure_filename

from ..extensions import db
from ..models import ChecklistItem, Document, Message, Room, RoomMember, User
from ..utils import ensure_room_slots, generate_invite_code, next_free_slot, normalize_text
from ..storage import get_storage

bp = Blueprint("api", __name__)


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


def _ensure_room_slots(room: Room) -> None:
    ensure_room_slots(room)


def _next_free_slot(room_id: int) -> int | None:
    return next_free_slot(room_id)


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

    stored = Message(room_id=room.id, user_id=current_user.id, content=f"[IA] {answer}")
    db.session.add(stored)
    db.session.commit()

    return jsonify({"answer": answer, "message_id": stored.id})


@bp.post("/register")
def register_post_api():
    data = request.get_json()
    email = normalize_text(data.get("email"))
    display_name = normalize_text(data.get("displayName"))
    password = data.get("password") or ""

    if not email or not display_name or len(password) < 6:
        return jsonify({"error": "Veuillez remplir tous les champs (mot de passe ≥ 6)."}), 400

    existing = User.query.filter_by(email=email).first()
    if existing:
        return jsonify({"error": "Email déjà utilisé."}), 400

    user = User(email=email, display_name=display_name)
    user.set_password(password)
    db.session.add(user)
    db.session.commit()

    login_user(user)
    return jsonify({"user": {"id": user.id, "displayName": user.display_name, "email": user.email}})


@bp.post("/login")
def login_post_api():
    data = request.get_json()
    email = normalize_text(data.get("email"))
    password = data.get("password") or ""

    user = User.query.filter_by(email=email).first()
    if not user or not user.check_password(password):
        return jsonify({"error": "Identifiants invalides."}), 401

    login_user(user)
    return jsonify({"user": {"id": user.id, "displayName": user.display_name, "email": user.email}})


@bp.get("/rooms")
@login_required
def get_user_rooms():
    memberships = (
        RoomMember.query.filter_by(user_id=current_user.id)
        .join(Room, RoomMember.room_id == Room.id)
        .order_by(Room.updated_at.desc())
        .all()
    )
    return jsonify([
        {
            "room": {
                "id": m.room.id,
                "name": m.room.name,
                "invite_code": m.room.invite_code,
            },
            "role": m.role,
        }
        for m in memberships
    ])


@bp.post("/rooms/create")
@login_required
def create_room_api():
    data = request.get_json()
    name = normalize_text(data.get("name"))
    if not name:
        return jsonify({"error": "Nom de room requis."}), 400

    invite_code = generate_invite_code()
    while Room.query.filter_by(invite_code=invite_code).first():
        invite_code = generate_invite_code()

    room = Room(name=name, invite_code=invite_code, owner_id=current_user.id)
    db.session.add(room)
    db.session.flush()

    membership = RoomMember(
        room_id=room.id,
        user_id=current_user.id,
        role="president",
        slot=0,
    )
    db.session.add(membership)
    db.session.commit()

    return jsonify({"room": {"id": room.id, "name": room.name, "invite_code": room.invite_code}})


@bp.post("/rooms/join")
@login_required
def join_room_api():
    data = request.get_json()
    invite_code = normalize_text(data.get("invite_code"))
    if not invite_code:
        return jsonify({"error": "Code d'invitation requis."}), 400

    room = Room.query.filter_by(invite_code=invite_code).first()
    if not room:
        return jsonify({"error": "Room non trouvée."}), 404

    existing = RoomMember.query.filter_by(room_id=room.id, user_id=current_user.id).first()
    if existing:
        return jsonify({"error": "Vous êtes déjà membre de cette room."}), 400

    slot = _next_free_slot(room.id)
    if slot is None:
        return jsonify({"error": "La room est pleine."}), 400

    membership = RoomMember(room_id=room.id, user_id=current_user.id, role="member", slot=slot)
    db.session.add(membership)
    db.session.commit()

    return jsonify({"room": {"id": room.id, "name": room.name, "invite_code": room.invite_code}})


@bp.get("/rooms/<int:room_id>")
@login_required
def get_room_details(room_id: int):
    room = Room.query.get_or_404(room_id)
    membership = _require_membership(room)
    ensure_room_slots(room)

    members = RoomMember.query.filter_by(room_id=room.id).order_by(RoomMember.slot.asc()).all()

    message_rows = (
        db.session.query(Message, User.display_name)
        .join(User, Message.user_id == User.id)
        .filter(Message.room_id == room.id)
        .order_by(Message.id.asc())
        .limit(200)
        .all()
    )

    checklist = ChecklistItem.query.filter_by(room_id=room.id).order_by(ChecklistItem.id.desc()).all()

    return jsonify(
        {
            "id": room.id,
            "name": room.name,
            "invite_code": room.invite_code,
            "notes_md": room.notes_md,
            "is_president": current_user.id == room.owner_id,
            "current_user": {
                "id": current_user.id,
                "display_name": current_user.display_name,
            },
            "members": [
                {
                    "user_id": m.user_id,
                    "display_name": m.user.display_name,
                    "slot": m.slot,
                    "role": m.role,
                    "is_online": _is_online(m.last_seen_at),
                }
                for m in members
            ],
            "messages": [
                {
                    "id": msg.id,
                    "user_id": msg.user_id,
                    "user_display_name": display_name,
                    "content": msg.content,
                    "created_at": msg.created_at.isoformat() + "Z",
                    "is_me": msg.user_id == current_user.id,
                }
                for (msg, display_name) in message_rows
            ],
            "checklist": [
                {
                    "id": item.id,
                    "title": item.title,
                    "done": item.done,
                }
                for item in checklist
            ],
            "documents": [
                {
                    "id": doc.id,
                    "filename": doc.filename,
                    "mime_type": doc.mime_type,
                    "size_bytes": doc.size_bytes,
                    "url": f"/api/docs/{doc.id}?inline=1",
                }
                for doc in Document.query.filter_by(room_id=room.id).order_by(Document.id.desc()).all()
            ],
        }
    )


@bp.post("/rooms/<int:room_id>/notes")
@login_required
def update_notes_api(room_id: int):
    room = Room.query.get_or_404(room_id)
    _require_membership(room)

    data = request.get_json(silent=True) or {}
    notes_md = data.get("notes_md")
    if notes_md is None:
        notes_md = request.form.get("notes_md")

    room.notes_md = notes_md if notes_md is not None else ""
    db.session.commit()
    return jsonify({"ok": True, "notes_md": room.notes_md})


@bp.post("/rooms/<int:room_id>/documents/upload")
@login_required
def upload_document_api(room_id: int):
    room = Room.query.get_or_404(room_id)
    _require_membership(room)

    file = request.files.get("file")
    if not file or not file.filename:
        return jsonify({"error": "Veuillez choisir un fichier."}), 400

    filename = secure_filename(file.filename)
    if not filename:
        return jsonify({"error": "Nom de fichier invalide."}), 400

    storage = get_storage()
    try:
        final_filename, stored_rel = storage.save(file, filename, room.id)
    except Exception as e:
        return jsonify({"error": f"Erreur stockage: {str(e)}"}), 500

    doc = Document(
        room_id=room.id,
        user_id=current_user.id,
        filename=final_filename,
        stored_path=stored_rel,
        mime_type=file.mimetype or "application/octet-stream",
        size_bytes=0,
    )
    
    if hasattr(storage, 'get_path'):
        try:
            doc.size_bytes = os.path.getsize(storage.get_path(stored_rel))
        except Exception:
            pass

    db.session.add(doc)
    db.session.commit()

    return jsonify(
        {
            "ok": True,
            "document": {
                "id": doc.id,
                "filename": doc.filename,
                "mime_type": doc.mime_type,
                "size_bytes": doc.size_bytes,
                "url": f"/api/docs/{doc.id}?inline=1",
            },
        }
    )


@bp.get("/docs/<int:doc_id>")
@login_required
def download_doc_api(doc_id: int):
    doc = Document.query.get_or_404(doc_id)
    room = Room.query.get_or_404(doc.room_id)
    _require_membership(room)

    storage = get_storage()
    inline = request.args.get("inline") in ("1", "true", "yes")

    if os.getenv("STORAGE_TYPE") == "s3" and hasattr(storage, 'get_presigned_url'):
        url = storage.get_presigned_url(doc.stored_path)
        if url:
            from flask import redirect
            return redirect(url)

    if hasattr(storage, 'get_path'):
        stored_path = storage.get_path(doc.stored_path)
        if stored_path.exists() and stored_path.is_file():
            return send_file(
                str(stored_path),
                as_attachment=not inline,
                download_name=doc.filename,
                mimetype=doc.mime_type or None,
            )

    return jsonify({"error": "Document introuvable."}), 404
