import os
from pathlib import Path

from dotenv import dotenv_values, load_dotenv
from flask import Flask, jsonify
from flask_cors import CORS
from sqlalchemy import inspect, text
from sqlalchemy import create_engine as sa_create_engine
from sqlalchemy.exc import OperationalError

from .config import Settings
from .extensions import db, login_manager
from .routes.auth import bp as auth_bp
from .routes.rooms import bp as rooms_bp
from .routes.api import bp as api_bp


def create_app() -> Flask:
    env_path = Path(__file__).resolve().parents[1] / ".env"
    env_example_path = Path(__file__).resolve().parents[1] / ".env.example"
    if env_path.exists():
        load_dotenv(env_path, override=True)
    else:
        load_dotenv(override=False)

    # Optional dev fallback: allow keeping some vars in .env.example (without overriding .env).
    if env_example_path.exists():
        example_values = dotenv_values(env_example_path)
        for k, v in example_values.items():
            if v is None:
                continue
            current = os.environ.get(k)
            # If the variable is missing OR present-but-empty, take the example value.
            # This avoids the "GROQ_API_KEY exists but is empty" issue.
            if current is None or current == "":
                os.environ[k] = v

    app = Flask(__name__, static_folder="static", template_folder="templates")
    CORS(app, resources={r"/api/*": {"origins": ["http://localhost:3000", "http://localhost:3001", "http://localhost:3004"]}})
    settings = Settings()

    # Determine project root for possible SQLite fallback file location.
    project_root = Path(__file__).resolve().parents[1]

    # Try connecting to the configured database URI (MySQL). If it fails,
    # fall back to a local SQLite file to allow running the app without MySQL.
    db_uri = settings.sqlalchemy_database_uri
    try:
        test_engine = sa_create_engine(db_uri, connect_args={"connect_timeout": 5})
        with test_engine.connect():
            pass
    except Exception:
        sqlite_path = project_root / "cloud.sqlite3"
        db_uri = f"sqlite:///{sqlite_path}"

    app.config.update(
        SECRET_KEY=settings.flask_secret_key,
        SQLALCHEMY_DATABASE_URI=db_uri,
        SQLALCHEMY_TRACK_MODIFICATIONS=False,
        UPLOAD_FOLDER=settings.upload_folder,
        MAX_CONTENT_LENGTH=settings.max_content_length_bytes,
        GROQ_API_KEY=settings.groq_api_key,
        GROQ_MODEL=settings.groq_model,
    )

    db.init_app(app)
    login_manager.init_app(app)

    # Make upload folder independent of current working directory.
    project_root = Path(app.root_path).parent
    upload_cfg = Path(app.config["UPLOAD_FOLDER"])
    upload_abs = upload_cfg if upload_cfg.is_absolute() else (project_root / upload_cfg)
    upload_abs.mkdir(parents=True, exist_ok=True)
    app.config["UPLOAD_FOLDER"] = str(upload_abs)

    app.register_blueprint(auth_bp, url_prefix="/api")
    app.register_blueprint(api_bp, url_prefix="/api")

    @app.get("/health")
    def health_root():
        return jsonify({"ok": True})

    @app.get("/ready")
    def ready_root():
        return jsonify({"ready": True})

    with app.app_context():
        from . import models  # noqa: F401

        try:
            db.create_all()

            # Lightweight DB migrations (no Alembic): add new columns when missing.
            inspector = inspect(db.engine)
            if "room_members" in inspector.get_table_names():
                existing_cols = {c["name"] for c in inspector.get_columns("room_members")}
                alters: list[str] = []
                if "slot" not in existing_cols:
                    alters.append("ALTER TABLE room_members ADD COLUMN slot INT NULL")
                if "last_seen_at" not in existing_cols:
                    alters.append("ALTER TABLE room_members ADD COLUMN last_seen_at DATETIME NULL")
                if alters:
                    for stmt in alters:
                        db.session.execute(text(stmt))
                    db.session.commit()
        except OperationalError as exc:
            raise RuntimeError(
                "Connexion MySQL impossible. Vérifie que la base 'cloud' existe, que le port est correct, "
                "et que DB_USER/DB_PASSWORD sont bien configurés dans un fichier .env (ex: DB_PASSWORD=...)."
            ) from exc

    return app
