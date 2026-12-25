"""Account services: Indian mobile normalisation and patient auto-onboarding."""

from __future__ import annotations

import re
import uuid

from accounts.models import PlatformUser

INDIAN_MOBILE_PATTERN = re.compile(r'^[6-9]\d{9}$')

MOBILE_PATIENT_EMAIL_DOMAIN = 'patients.gravix.local'


def normalize_indian_mobile(raw_phone) -> str | None:
    """Return a bare 10-digit Indian mobile number or ``None`` when invalid.

    Accepts values like ``+91 98230-11223``, ``098230 11223`` and
    ``0091 9823011223`` and strips spaces, hyphens, the ``+91`` country code
    and any single leading zero before validating ``^[6-9]\\d{9}$``.
    """
    if raw_phone is None:
        return None

    digits = re.sub(r'\D', '', str(raw_phone))
    if len(digits) == 14 and digits.startswith('0091'):
        digits = digits[4:]
    if len(digits) == 12 and digits.startswith('91'):
        digits = digits[2:]
    if len(digits) == 11 and digits.startswith('0'):
        digits = digits[1:]

    if not INDIAN_MOBILE_PATTERN.match(digits):
        return None
    return digits


def mobile_patient_email(phone_number: str) -> str:
    """Deterministic synthetic email for a patient onboarded via mobile OTP."""
    return f'mobile.{phone_number}@{MOBILE_PATIENT_EMAIL_DOMAIN}'


def ensure_patient_for_mobile(phone_number: str) -> tuple[PlatformUser, bool]:
    """Return ``(user, created)`` for a PATIENT mobile account.

    Existing users are returned untouched. Brand-new mobile numbers get a
    linked ``PatientProfile`` plus a ``PlatformUser(role="PATIENT")`` with an
    unusable random password so OTP remains the only sign-in path.
    """
    from patients.models import PatientProfile

    user = (
        PlatformUser.objects.select_related('linked_patient')
        .filter(phone_number=phone_number)
        .first()
    )
    if user is not None:
        if user.role == PlatformUser.Role.PATIENT and user.linked_patient is None:
            patient = _get_or_create_mobile_patient(phone_number)
            user.linked_patient = patient
            user.save(update_fields=['linked_patient'])
        return user, False

    patient = _get_or_create_mobile_patient(phone_number)
    user = PlatformUser(
        email=mobile_patient_email(phone_number),
        role=PlatformUser.Role.PATIENT,
        linked_patient=patient,
        phone_number=phone_number,
        is_active=True,
    )
    user.set_password(uuid.uuid4().hex)
    user.save()
    return user, True


def _get_or_create_mobile_patient(phone_number: str):
    from patients.models import PatientProfile

    patient = (
        PatientProfile.objects.filter(phone=phone_number)
        .order_by('created_at')
        .first()
    )
    if patient is not None:
        return patient

    email = mobile_patient_email(phone_number)
    patient = PatientProfile.objects.filter(email=email).first()
    if patient is not None:
        if patient.phone != phone_number:
            patient.phone = phone_number
            patient.save(update_fields=['phone'])
        return patient

    return PatientProfile.objects.create(
        full_name=f'Mobile Patient {phone_number[-4:]}',
        email=email,
        phone=phone_number,
        blood_group='O+',
        critical_allergies='None',
    )
