import os
from dataclasses import dataclass, field
from urllib.parse import quote_plus


def _env(name: str, default: str = "") -> str:
    value = os.getenv(name)
    return default if value is None else value


@dataclass(frozen=True)
class Settings:
    flask_secret_key: str = field(default_factory=lambda: _env("FLASK_SECRET_KEY", "dev-secret-key"))

    db_host: str = field(default_factory=lambda: _env("DB_HOST", "localhost"))
    db_port: int = field(default_factory=lambda: int(_env("DB_PORT", "5432")))
    db_name: str = field(default_factory=lambda: _env("DB_NAME", "cloud"))
    db_user: str = field(default_factory=lambda: _env("DB_USER", "postgres"))
    db_password: str = field(default_factory=lambda: _env("DB_PASSWORD", "postgres"))
    db_driver: str = field(default_factory=lambda: _env("DB_DRIVER", "postgresql+psycopg2"))

    upload_folder: str = field(default_factory=lambda: _env("UPLOAD_FOLDER", "uploads"))
    max_content_length_bytes: int = field(
        default_factory=lambda: int(_env("MAX_CONTENT_LENGTH_MB", "20")) * 1024 * 1024
    )

    groq_api_key: str = field(default_factory=lambda: _env("GROQ_API_KEY", ""))
    # Groq deprecations: llama3-70b-8192 was decommissioned (see Groq deprecations page).
    groq_model: str = field(default_factory=lambda: _env("GROQ_MODEL", "llama-3.3-70b-versatile"))

    @property
    def sqlalchemy_database_uri(self) -> str:
        # Supports both MySQL and PostgreSQL depending on DB_DRIVER
        password_part = quote_plus(self.db_password)
        if "mysql" in self.db_driver:
            return f"{self.db_driver}://{self.db_user}:{password_part}@{self.db_host}:{self.db_port}/{self.db_name}?charset=utf8mb4"
        return f"{self.db_driver}://{self.db_user}:{password_part}@{self.db_host}:{self.db_port}/{self.db_name}"
