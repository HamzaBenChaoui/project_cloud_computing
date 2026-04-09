import os
from pathlib import Path
from datetime import datetime

from flask import Blueprint, abort, current_app, flash, redirect, render_template, request, send_file, url_for
from flask_login import current_user, login_required
from werkzeug.utils import secure_filename

from ..extensions import db
from ..models import ChecklistItem, Document, Message, Room, RoomMember, User
from ..utils import generate_invite_code, normalize_text, render_markdown_safe

bp = Blueprint("rooms", __name__)


def _require_membership(room: Room) -> RoomMember:
    membership = RoomMember.query.filter_by(room_id=room.id, user_id=current_user.id).first()
    if not membership:
        abort(403)
    return membership


def _ensure_room_slots(room: Room) -> None:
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


def _next_free_slot(room_id: int) -> int | None:
    used = {s for (s,) in db.session.query(RoomMember.slot).filter_by(room_id=room_id).all() if s is not None}
    for slot in range(1, 5):
        if slot not in used:
            return slot
    return None


@bp.get("/")
def index():
    if current_user.is_authenticated:
        return redirect(url_for("rooms.rooms"))
    return redirect(url_for("auth.login"))


@bp.get("/rooms")
@login_required
def rooms():
    memberships = (
        RoomMember.query.filter_by(user_id=current_user.id)
        .join(Room, RoomMember.room_id == Room.id)
        .order_by(Room.updated_at.desc())
        .all()
    )
    return render_template("rooms/rooms.html", memberships=memberships)


@bp.post("/rooms/create")
@login_required
def create_room():
    name = normalize_text(request.form.get("name"))
    if not name:
        flash("Nom de room requis.", "error")
        return redirect(url_for("rooms.rooms"))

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
        last_seen_at=datetime.utcnow(),
    )
    db.session.add(membership)
    db.session.commit()

    return redirect(url_for("rooms.room", room_id=room.id))


@bp.post("/rooms/join")
@login_required
def join_room():
    code = normalize_text(request.form.get("invite_code")).upper()
    room = Room.query.filter_by(invite_code=code).first()
    if not room:
        flash("Code d’invitation invalide.", "error")
        return redirect(url_for("rooms.rooms"))

    existing = RoomMember.query.filter_by(room_id=room.id, user_id=current_user.id).first()
    if existing:
        return redirect(url_for("rooms.room", room_id=room.id))

    slot = _next_free_slot(room.id)
    if slot is None:
        flash("Room complète (président + 4 membres).", "error")
        return redirect(url_for("rooms.rooms"))

    db.session.add(
        RoomMember(
            room_id=room.id,
            user_id=current_user.id,
            role="member",
            slot=slot,
            last_seen_at=datetime.utcnow(),
        )
    )
    db.session.commit()
    return redirect(url_for("rooms.room", room_id=room.id))


@bp.get("/rooms/<int:room_id>")
@login_required
def room(room_id: int):
    room = Room.query.get_or_404(room_id)
    membership = _require_membership(room)
    if membership.last_seen_at is None or (datetime.utcnow() - membership.last_seen_at).total_seconds() > 5:
        membership.last_seen_at = datetime.utcnow()
        db.session.commit()

    is_president = (current_user.id == room.owner_id) or (membership.role == "president") or (membership.slot == 0)

    _ensure_room_slots(room)

    members = (
        RoomMember.query.filter_by(room_id=room.id)
        .join(User, RoomMember.user_id == User.id)
        .order_by(RoomMember.slot.is_(None), RoomMember.slot.asc(), RoomMember.created_at.asc())
        .all()
    )

    by_slot = {m.slot: m for m in members if m.slot is not None}
    member_slots = [by_slot.get(i) for i in range(0, 5)]

    messages = Message.query.filter_by(room_id=room.id).order_by(Message.id.desc()).limit(50).all()[::-1]
    checklist = ChecklistItem.query.filter_by(room_id=room.id).order_by(ChecklistItem.id.desc()).all()
    documents = Document.query.filter_by(room_id=room.id).order_by(Document.id.desc()).all()

    notes_html = render_markdown_safe(room.notes_md)

    return render_template(
        "rooms/room.html",
        room=room,
        members=members,
        member_slots=member_slots,
        messages=messages,
        checklist=checklist,
        documents=documents,
        notes_html=notes_html,
        is_president=is_president,
    )


@bp.post("/rooms/<int:room_id>/notes")
@login_required
def update_notes(room_id: int):
    room = Room.query.get_or_404(room_id)
    _require_membership(room)

    room.notes_md = request.form.get("notes_md") or ""
    db.session.commit()
    flash("Notes mises à jour.", "success")
    return redirect(url_for("rooms.room", room_id=room.id) + "#notes")


@bp.post("/rooms/<int:room_id>/upload")
@login_required
def upload_doc(room_id: int):
    room = Room.query.get_or_404(room_id)
    _require_membership(room)

    file = request.files.get("file")
    if not file or not file.filename:
        flash("Veuillez choisir un fichier.", "error")
        return redirect(url_for("rooms.room", room_id=room.id) + "#docs")

    filename = secure_filename(file.filename)
    if not filename:
        flash("Nom de fichier invalide.", "error")
        return redirect(url_for("rooms.room", room_id=room.id) + "#docs")

    project_root = Path(current_app.root_path).parent
    upload_root_cfg = Path(current_app.config["UPLOAD_FOLDER"])
    upload_root_base = upload_root_cfg if upload_root_cfg.is_absolute() else (project_root / upload_root_cfg)
    upload_root = upload_root_base / str(room.id)
    upload_root.mkdir(parents=True, exist_ok=True)

    # Avoid overwriting existing files by appending a numeric suffix.
    stored_path = upload_root / filename
    if stored_path.exists():
        stem = Path(filename).stem
        suffix = Path(filename).suffix
        i = 2
        while True:
            candidate = upload_root / f"{stem}-{i}{suffix}"
            if not candidate.exists():
                stored_path = candidate
                filename = candidate.name
                break
            i += 1

    file.save(stored_path)

    # Persist a stable relative path so changing UPLOAD_FOLDER later doesn't break existing docs.
    stored_rel = f"{room.id}/{filename}"

    doc = Document(
        room_id=room.id,
        user_id=current_user.id,
        filename=filename,
        stored_path=stored_rel,
        mime_type=file.mimetype or "application/octet-stream",
        size_bytes=os.path.getsize(stored_path),
    )
    db.session.add(doc)
    db.session.commit()

    flash("Fichier uploadé.", "success")
    return redirect(url_for("rooms.room", room_id=room.id) + "#docs")


@bp.get("/docs/<int:doc_id>")
@login_required
def download_doc(doc_id: int):
    doc = Document.query.get_or_404(doc_id)
    room = Room.query.get_or_404(doc.room_id)
    _require_membership(room)

    # Resolve the doc path robustly:
    # - New records store a relative path like "<room_id>/<filename>".
    # - Old records may store paths relative to the project root, or even absolute paths.
    project_root = Path(current_app.root_path).parent
    upload_root_cfg = Path(current_app.config["UPLOAD_FOLDER"])
    upload_root = upload_root_cfg if upload_root_cfg.is_absolute() else (project_root / upload_root_cfg)

    raw = (doc.stored_path or "").replace("\\", "/").lstrip("/")
    raw_path = Path(raw)

    candidates: list[Path] = []
    if raw and raw_path.is_absolute():
        candidates.append(raw_path)
    elif raw:
        candidates.append(project_root / raw_path)
        candidates.append(upload_root / raw_path)

    # Preferred canonical location
    candidates.append(upload_root / str(room.id) / doc.filename)
    # Common legacy locations
    candidates.append(project_root / "uploads" / str(room.id) / doc.filename)
    candidates.append(project_root / "collabroom" / "uploads" / str(room.id) / doc.filename)

    stored_path: Path | None = None
    for c in candidates:
        try:
            if c.exists() and c.is_file():
                stored_path = c
                break
        except OSError:
            continue

    inline = request.args.get("inline") in ("1", "true", "yes")

    if stored_path is None:
        if inline:
            return ("Document introuvable sur le disque.", 404)
        flash("Document introuvable sur le disque (upload supprimé ou chemin invalide).", "error")
        return redirect(url_for("rooms.room", room_id=room.id) + "#docs")

    # Auto-heal stored_path to the stable relative form if needed.
    healed_rel = f"{room.id}/{doc.filename}"
    if doc.stored_path != healed_rel:
        try:
            doc.stored_path = healed_rel
            db.session.commit()
        except Exception:
            db.session.rollback()

    return send_file(
        str(stored_path),
        as_attachment=not inline,
        download_name=doc.filename,
        mimetype=doc.mime_type or None,
    )
