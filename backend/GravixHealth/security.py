"""Input sanitization and security utilities."""

from __future__ import annotations

import re
from django.utils.html import strip_tags


def sanitize_text(value: str) -> str:
    """Strip HTML tags and normalize whitespace."""
    if not isinstance(value, str):
        return value if value is not None else ''
    # Remove all HTML/script tags
    cleaned = strip_tags(value)
    # Collapse multiple whitespace characters (including newlines/spaces) if desired,
    # or preserve single newlines while removing control tags.
    # Here we strip tags and clean up excessive surrounding whitespace.
    cleaned = re.sub(r'[ \t]+', ' ', cleaned).strip()
    return cleaned


def sanitize_value(value):
    """Recursively sanitize strings, lists, and dicts."""
    if isinstance(value, str):
        return sanitize_text(value)
    if isinstance(value, list):
        return [sanitize_value(item) for item in value]
    if isinstance(value, dict):
        return {k: sanitize_value(v) for k, v in value.items()}
    return value
