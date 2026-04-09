import re
import secrets

import bleach
import markdown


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
