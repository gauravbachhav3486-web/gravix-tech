"""Structured, strictly role-scoped notifications for the portals."""

from __future__ import annotations

import uuid
from typing import Any

from django.db.models import Q

from GravixHealth.auth import _canonical_demo_email
from accounts.models import Notification

ROLE_EVENT_TYPES: dict[str, frozenset[str]] = {
    'PATIENT': frozenset({
        'APPOINTMENT_BOOKED',
        'TOKEN_ISSUED',
        'RX_ISSUED',
        'REFUND_UPDATED',
        'EMERGENCY_QR_ACCESSED',
        'CONSULTATION_COMPLETED',
    }),
    'DOCTOR': frozenset({
        'APPOINTMENT_BOOKED',
        'REPORT_UPLOADED',
        'DOCTOR_VERIFIED',
        'TRIAL_REMINDER',
        'UPI_PAYMENT_RECEIVED',
        'DAILY_CLOSING_SUMMARY',
    }),
    'RECEPTIONIST': frozenset({
        'APPOINTMENT_BOOKED',
        'TOKEN_ISSUED',
        'UPI_PAYMENT_RECEIVED',
    }),
    'SUPER_ADMIN': frozenset({
        'CERT_PENDING_REVIEW',
        'REFUND_UPDATED',
        'GRIEVANCE_UPDATED',
    }),
}

ALLOWED_PARAM_KEYS = frozenset({
    'doctor_name',
    'patient_name',
    'clinic_name',
    'token',
    'amount',
    'reason',
    'case_id',
})

ROLE_DEFAULT_TABS: dict[str, str] = {
    'PATIENT': 'health',
    'DOCTOR': 'opd',
    'RECEPTIONIST': 'queue',
    'SUPER_ADMIN': 'overview',
}

EVENT_TARGET_TABS: dict[str, dict[str, str]] = {
    'PATIENT': {
        'APPOINTMENT_BOOKED': 'book',
        'TOKEN_ISSUED': 'book',
        'RX_ISSUED': 'health',
        'REFUND_UPDATED': 'health',
        'EMERGENCY_QR_ACCESSED': 'family',
        'CONSULTATION_COMPLETED': 'health',
    },
    'DOCTOR': {
        'APPOINTMENT_BOOKED': 'opd',
        'REPORT_UPLOADED': 'opd',
        'DOCTOR_VERIFIED': 'clinic',
        'TRIAL_REMINDER': 'subscription',
        'UPI_PAYMENT_RECEIVED': 'accounts',
        'DAILY_CLOSING_SUMMARY': 'accounts',
    },
    'RECEPTIONIST': {
        'APPOINTMENT_BOOKED': 'queue',
        'TOKEN_ISSUED': 'queue',
        'UPI_PAYMENT_RECEIVED': 'clinic',
    },
    'SUPER_ADMIN': {
        'CERT_PENDING_REVIEW': 'credentialing',
        'REFUND_UPDATED': 'refunds',
        'GRIEVANCE_UPDATED': 'grievances',
    },
}


def sanitize_notification_params(params: Any) -> dict[str, str]:
    if not isinstance(params, dict):
        return {}
    sanitized: dict[str, str] = {}
    for key in ALLOWED_PARAM_KEYS:
        value = params.get(key)
        if value is None:
            continue
        if isinstance(value, (str, int, float)):
            text = str(value).strip()
            if text:
                sanitized[key] = text[:200]
    return sanitized


def canonical_recipient_email(email: Any) -> str:
    if not isinstance(email, str):
        return ''
    return _canonical_demo_email(email.strip().lower())


def _as_uuid(value: Any) -> uuid.UUID | None:
    if not value:
        return None
    try:
        return uuid.UUID(str(value))
    except (ValueError, AttributeError, TypeError):
        return None


def notification_queryset_for_actor(actor: Any, request=None):
    role = str(actor.get('role', '') if isinstance(actor, dict) else '')
    allowed_events = ROLE_EVENT_TYPES.get(role)
    if not allowed_events:
        return Notification.objects.none()

    queryset = Notification.objects.filter(role=role, event_type__in=allowed_events)
    email = canonical_recipient_email(actor.get('email') if isinstance(actor, dict) else '')

    if role == 'SUPER_ADMIN':
        return queryset

    if role == 'RECEPTIONIST':
        clinic_slug = str(actor.get('clinic_slug', '') if isinstance(actor, dict) else '').strip()
        if not clinic_slug:
            return queryset.none()
        return queryset.filter(clinic_slug=clinic_slug)

    profile_id = _as_uuid(actor.get('profile_id') if isinstance(actor, dict) else None)
    if profile_id is not None:
        return queryset.filter(Q(recipient_profile_id=profile_id) | Q(recipient_email=email))
    if email:
        return queryset.filter(recipient_email=email)

    active_patient_id = None
    if role == 'PATIENT' and request is not None:
        active_patient_id = (
            request.query_params.get('patient_id')
            or request.headers.get('X-Active-Patient-Id')
        )
    active_uuid = _as_uuid(active_patient_id)
    if active_uuid is not None:
        return queryset.filter(recipient_profile_id=active_uuid)
    return queryset.none()


def create_notification(
    *,
    role: str,
    event_type: str,
    params: dict[str, Any] | None = None,
    recipient_email: str = '',
    recipient_profile_id: Any = None,
    clinic_slug: str = '',
    target_tab: str = '',
) -> Notification:
    if event_type not in ROLE_EVENT_TYPES.get(role, frozenset()):
        raise ValueError(f'Event {event_type} is not allowed for role {role}')
    return Notification.objects.create(
        role=role,
        event_type=event_type,
        params=sanitize_notification_params(params or {}),
        recipient_email=canonical_recipient_email(recipient_email),
        recipient_profile_id=_as_uuid(recipient_profile_id),
        clinic_slug=clinic_slug.strip(),
        target_tab=target_tab or EVENT_TARGET_TABS.get(role, {}).get(event_type, ROLE_DEFAULT_TABS[role]),
    )
