from flask import Blueprint, flash, redirect, render_template, request, url_for
from flask_login import login_required, login_user, logout_user

from ..extensions import db
from ..models import User
from ..utils import normalize_text

bp = Blueprint("auth", __name__)


@bp.get("/register")
def register():
    return render_template("auth/register.html")


@bp.post("/register")
def register_post():
    email = normalize_text(request.form.get("email"))
    display_name = normalize_text(request.form.get("display_name"))
    password = request.form.get("password") or ""

    if not email or not display_name or len(password) < 6:
        flash("Veuillez remplir tous les champs (mot de passe ≥ 6).", "error")
        return redirect(url_for("auth.register"))

    existing = User.query.filter_by(email=email).first()
    if existing:
        flash("Email déjà utilisé.", "error")
        return redirect(url_for("auth.register"))

    user = User(email=email, display_name=display_name)
    user.set_password(password)
    db.session.add(user)
    db.session.commit()

    login_user(user)
    return redirect(url_for("rooms.rooms"))


@bp.get("/login")
def login():
    return render_template("auth/login.html")


@bp.post("/login")
def login_post():
    email = normalize_text(request.form.get("email"))
    password = request.form.get("password") or ""

    user = User.query.filter_by(email=email).first()
    if not user or not user.check_password(password):
        flash("Identifiants invalides.", "error")
        return redirect(url_for("auth.login"))

    login_user(user)
    return redirect(url_for("rooms.rooms"))


@bp.post("/logout")
@login_required
def logout():
    logout_user()
    return redirect(url_for("auth.login"))
