"""Server-side role and consent isolation for the zero-login demo."""

from __future__ import annotations

from django.core.exceptions import PermissionDenied
from rest_framework.permissions import BasePermission

from doctors.services import REQUIRED_VERIFICATION_STATUS, get_doctor
from patients.services import check_doctor_consent


VALID_ROLES = {'PATIENT', 'DOCTOR', 'SUPER_ADMIN'}


def _actor(request) -> dict:
    return getattr(request, 'demo_actor', None) or {}


class IsPatientActor(BasePermission):
    message = "A patient demo actor is required"

    def has_permission(self, request, view):
        actor = _actor(request)
        if actor.get('role') != 'PATIENT' or not actor.get('profile_id'):
            raise PermissionDenied(self.message)
        return True


class IsDoctorActor(BasePermission):
    message = "A doctor demo actor is required"

    def has_permission(self, request, view):
        actor = _actor(request)
        if actor.get('role') != 'DOCTOR' or not actor.get('profile_id'):
            raise PermissionDenied(self.message)
        return True


class IsSuperAdminActor(BasePermission):
    message = "A Super Admin demo actor is required"

    def has_permission(self, request, view):
        actor = _actor(request)
        if actor.get('role') != 'SUPER_ADMIN':
            raise PermissionDenied(self.message)
        return True


class IsAnyDemoActor(BasePermission):
    message = "A valid demo actor is required"

    def has_permission(self, request, view):
        actor = _actor(request)
        if actor.get('role') not in VALID_ROLES:
            raise PermissionDenied(self.message)
        if actor.get('role') != 'SUPER_ADMIN' and not actor.get('profile_id'):
            raise PermissionDenied(self.message)
        return True


class HasActivePatientConsent(BasePermission):
    """Double lock: active reviewed doctor + active patient consent."""

    message = "Active consent from an active, platform-reviewed doctor is required"

    def has_permission(self, request, view):
        actor = _actor(request)
        if actor.get('role') != 'DOCTOR' or not actor.get('profile_id'):
            raise PermissionDenied(self.message)

        doctor = get_doctor(actor['profile_id'])
        if doctor is None:
            raise PermissionDenied(self.message)
        if not doctor.is_active:
            raise PermissionDenied(self.message)
        if doctor.verification_status != REQUIRED_VERIFICATION_STATUS:
            raise PermissionDenied(self.message)

        patient_id = view.kwargs.get('patient_id')
        if not patient_id or not check_doctor_consent(patient_id, doctor.id):
            raise PermissionDenied(self.message)
        return True
