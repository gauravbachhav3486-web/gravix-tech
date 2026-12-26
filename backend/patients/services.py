"""Public contract for patient-owned data. No other module may query ConsentGrant directly."""

from __future__ import annotations

from django.core.exceptions import PermissionDenied
from django.db import transaction
from django.utils import timezone

from .models import ConsentGrant, PatientProfile


def _pk(value):
    return getattr(value, 'pk', value)


def get_consented_patient_ids(doctor_id) -> list[str]:
    """Public contract returning active consent patient IDs for a doctor."""
    return [
        str(pid)
        for pid in ConsentGrant.objects.filter(doctor_id=doctor_id, is_active=True)
        .values_list('patient_id', flat=True)
    ]


def check_doctor_consent(patient_id, doctor_id) -> bool:
    """Return True only when an active patient -> doctor consent grant exists."""
    if not patient_id or not doctor_id:
        return False
    return ConsentGrant.objects.filter(
        patient_id=patient_id,
        doctor_id=doctor_id,
        is_active=True,
    ).exists()


def has_active_consent(patient_id, doctor_id) -> bool:
    """Alias used by security contracts."""
    return check_doctor_consent(patient_id, doctor_id)


def get_patient_profile(patient_id):
    return PatientProfile.objects.filter(pk=patient_id).first()


def resolve_patient_for_actor(patient_id, actor_profile_id):
    """Return the target patient when the actor owns it or is its guardian."""
    if not patient_id:
        return None
    patient = (
        PatientProfile.objects.select_related('guardian').filter(pk=patient_id).first()
    )
    if patient is None:
        return None
    actor_key = str(actor_profile_id or '')
    owns_patient = str(patient.id) == actor_key
    is_dependent = patient.guardian_id is not None and str(patient.guardian_id) == actor_key
    if not owns_patient and not is_dependent:
        raise PermissionDenied('Family patient access is not permitted')
    return patient


def resolve_active_patient(request):
    """Resolve the acting patient, honouring ``patient_id`` / ``X-Active-Patient-Id``."""
    actor = getattr(request, 'demo_actor', None) or {}
    actor_profile_id = actor.get('profile_id')
    resolved_id = (
        request.query_params.get('patient_id')
        or request.headers.get('X-Active-Patient-Id')
    )
    if not resolved_id:
        if not actor_profile_id:
            raise PermissionDenied('A patient profile is required')
        return PatientProfile.objects.filter(pk=actor_profile_id, is_active=True).first()
    return resolve_patient_for_actor(resolved_id, actor_profile_id)


def get_patient_by_emergency_token(token):
    """Resolve an active patient from a scanned emergency QR token."""
    token = (token or '').strip()
    if not token:
        return None
    return PatientProfile.objects.filter(
        emergency_token=token,
        is_active=True,
    ).first()


@transaction.atomic
def grant_doctor_consent(patient, doctor):
    """Return ``(consent, created)`` while preserving revoked consent history."""
    active = ConsentGrant.objects.filter(
        patient_id=_pk(patient),
        doctor_id=_pk(doctor),
        is_active=True,
    ).first()
    if active:
        return active, False

    consent = ConsentGrant.objects.create(patient=patient, doctor=doctor)
    return consent, True


@transaction.atomic
def revoke_doctor_consent(patient, doctor) -> int:
    """Revoke the active grant for the pair and return the number updated."""
    return ConsentGrant.objects.filter(
        patient_id=_pk(patient),
        doctor_id=_pk(doctor),
        is_active=True,
    ).update(is_active=False, revoked_at=timezone.now())


# Backwards-compatible service aliases for older call sites.
grant_consent = grant_doctor_consent


def revoke_consent(patient_id, doctor_id) -> int:
    return revoke_doctor_consent(patient_id, doctor_id)


def get_consent_protected_timeline(patient_id, doctor_id):
    """Build a consent-gated snapshot without leaking other modules' queries."""
    if not check_doctor_consent(patient_id, doctor_id):
        raise PermissionDenied("Active patient consent is required")

    patient = PatientProfile.objects.filter(pk=patient_id, is_active=True).first()
    if patient is None:
        return None

    grants = (
        ConsentGrant.objects.filter(patient=patient)
        .select_related('doctor')
        .order_by('-granted_at')
    )
    consent_history = [
        {
            'doctor_id': str(grant.doctor_id),
            'doctor_name': grant.doctor.full_name,
            'medical_system': grant.doctor.medical_system,
            'specialty': grant.doctor.specialty,
            'is_active': grant.is_active,
            'granted_at': grant.granted_at.isoformat(),
            'revoked_at': grant.revoked_at.isoformat() if grant.revoked_at else None,
        }
        for grant in grants
    ]

    return {
        'patient': {
            'id': str(patient.id),
            'full_name': patient.full_name,
            'email': patient.email,
            'phone': patient.phone,
            'blood_group': patient.blood_group,
            'critical_allergies': patient.critical_allergies,
            'age': patient.age,
            'gender': patient.gender,
            'emergency_contact_name': patient.emergency_contact_name,
            'emergency_contact_phone': patient.emergency_contact_phone,
        },
        'active_consents': [item for item in consent_history if item['is_active']],
        'consent_history': consent_history,
        'timeline_events': [],
        'note': (
            'Clinical reports are stored in the private vault and remain '
            'accessible only through consent-checked reports_ai endpoints.'
        ),
    }
