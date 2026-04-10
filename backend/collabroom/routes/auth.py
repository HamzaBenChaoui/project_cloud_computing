from flask import Blueprint, request, jsonify
from flask_login import login_user, logout_user, login_required, current_user

from ..extensions import db
from ..models import User
from ..utils import normalize_text

bp = Blueprint("auth", __name__)

# REGISTER
@bp.post("/register")
def register():
    data = request.get_json()

    email = normalize_text(data.get("email"))
    display_name = normalize_text(data.get("display_name"))
    password = data.get("password") or ""

    if not email or not display_name or len(password) < 6:
        return jsonify({
            "error": "Tous les champs sont requis (mot de passe ≥ 6)."
        }), 400

    existing = User.query.filter_by(email=email).first()
    if existing:
        return jsonify({
            "error": "Email déjà utilisé."
        }), 409

    user = User(email=email, display_name=display_name)
    user.set_password(password)

    db.session.add(user)
    db.session.commit()

    login_user(user)

    return jsonify({
        "message": "User created",
        "user": {
            "id": user.id,
            "email": user.email,
            "display_name": user.display_name
        }
    }), 201


# LOGIN
@bp.post("/login")
def login():
    data = request.get_json()

    email = normalize_text(data.get("email"))
    password = data.get("password") or ""

    user = User.query.filter_by(email=email).first()

    if not user or not user.check_password(password):
        return jsonify({
            "error": "Identifiants invalides"
        }), 401

    login_user(user)

    return jsonify({
        "message": "Login success",
        "user": {
            "id": user.id,
            "email": user.email,
            "display_name": user.display_name
        }
    }), 200


# LOGOUT
@bp.post("/logout")
@login_required
def logout():
    logout_user()
    return jsonify({
        "message": "Logged out"
    }), 200


# GET CURRENT USER (optional but useful)
@bp.get("/me")
def me():
    if not current_user.is_authenticated:
        return jsonify({"user": None}), 200

    return jsonify({
        "user": {
            "id": current_user.id,
            "email": current_user.email,
            "display_name": current_user.display_name
        }
    })