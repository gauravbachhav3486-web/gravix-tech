"""Public contract for immutable, metadata-only audit logging."""

from __future__ import annotations

import hashlib

from django.conf import settings

from .models import AuditLog


def hash_actor_id(actor_id) -> str:
    digest = hashlib.sha256(
        f"{settings.SECRET_KEY}:{actor_id or 'anonymous'}".encode()
    ).hexdigest()[:12]
    return f"usr_{digest}"


def record_audit_log(
    actor_id,
    actor_role: str,
    action_type: str,
    resource_type: str,
    metadata: dict | None = None,
) -> AuditLog:
    """Persist metadata about an action. Never pass clinical record contents."""
    return AuditLog.objects.create(
        actor_hashed_id=hash_actor_id(actor_id),
        actor_role=actor_role,
        action_type=action_type,
        target_resource_type=resource_type,
        metadata_json=metadata or {},
    )


def log_audit_event(
    actor_id,
    actor_role: str,
    action_type: str,
    resource_type: str,
    metadata: dict | None = None,
) -> AuditLog:
    """Explicit alias for the cross-module audit contract."""
    return record_audit_log(
        actor_id,
        actor_role,
        action_type,
        resource_type,
        metadata,
    )


def record_actor_event(
    *,
    actor,
    action_type: str,
    resource_type: str,
    metadata: dict | None = None,
) -> AuditLog:
    """Convenience wrapper for views holding a resolved demo actor."""
    actor = actor or {}
    actor_id = (
        actor.get('email')
        or actor.get('profile_id')
        or actor.get('role')
        or 'anonymous'
    )
    return record_audit_log(
        actor_id,
        actor.get('role', 'SYSTEM'),
        action_type,
        resource_type,
        metadata,
    )
