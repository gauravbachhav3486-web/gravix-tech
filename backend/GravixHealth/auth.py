"""Dual-mode authentication: HttpOnly JWT cookie first, falling back to X-Demo headers when DEBUG=True."""

from __future__ import annotations

from django.conf import settings
from django.core.exceptions import ObjectDoesNotExist
from django.db import DatabaseError, OperationalError
from rest_framework.authentication import BaseAuthentication
from rest_framework.exceptions import AuthenticationFailed

from GravixHealth.jwt_utils import verify_jwt_token

VALID_ROLES = {"PATIENT", "DOCTOR", "RECEPTIONIST", "SUPER_ADMIN"}
SUPER_ADMIN_EMAIL = "admin@gravixhealth.demo"
SUPER_ADMIN_DISPLAY_NAME = "Platform Admin"
DEMO_EMAIL_ALIAS_DOMAIN = "demo.gravix"
SEEDED_EMAIL_DOMAIN = "gravixhealth.demo"


def _canonical_demo_email(email: str) -> str:
    local_part, separator, domain = email.partition("@")
    if separator and domain.lower() == DEMO_EMAIL_ALIAS_DOMAIN:
        return f"{local_part}@{SEEDED_EMAIL_DOMAIN}"
    return email


class DemoActor(dict):
    """Dict/attribute hybrid so callers can use either access style."""

    def __getattr__(self, item):
        try:
            return self[item]
        except KeyError as exc:
            raise AttributeError(item) from exc


def _staff_actor(staff) -> DemoActor:
    workspace = staff.clinic_workspace
    return DemoActor(
        role="RECEPTIONIST",
        profile_id=None,
        email=staff.user.email,
        display_name=staff.staff_name,
        clinic_workspace_id=str(workspace.id),
        clinic_doctor_id=str(workspace.doctor_id),
        clinic_slug=workspace.slug,
        clinic_name=workspace.clinic_name,
        staff_name=staff.staff_name,
    )


def _resolve_staff(email: str = ""):
    from doctors.models import ClinicStaff

    queryset = ClinicStaff.objects.select_related("user", "clinic_workspace").filter(
        is_active=True,
        user__is_active=True,
        clinic_workspace__is_active=True,
    )
    if not email:
        return None
    return queryset.filter(user__email__iexact=email).first()


def _fallback_actor(role: str, email: str = "") -> DemoActor:
    if role == "DOCTOR":
        return DemoActor(
            role=role,
            profile_id=None,
            email=email or "doctor@gravixhealth.demo",
            display_name="Demo Doctor",
        )
    if role == "RECEPTIONIST":
        return DemoActor(
            role=role,
            profile_id=None,
            email=email or "reception@gravixhealth.demo",
            display_name="Demo Receptionist",
        )
    if role == "SUPER_ADMIN":
        return DemoActor(
            role=role,
            profile_id=None,
            email=email or SUPER_ADMIN_EMAIL,
            display_name=SUPER_ADMIN_DISPLAY_NAME,
        )
    return DemoActor(
        role="PATIENT",
        profile_id=None,
        email=email or "patient@gravixhealth.demo",
        display_name="Demo Patient",
    )


def _profile_actor(role: str, profile) -> DemoActor:
    return DemoActor(
        role=role,
        profile_id=profile.id,
        email=profile.email,
        display_name=profile.full_name,
    )


def _resolve_profile(role: str, email: str):
    if role == "PATIENT":
        from patients.models import PatientProfile

        queryset = PatientProfile.objects.all()
        if email:
            profile = queryset.filter(email__iexact=email).first()
            if profile:
                return profile
        return queryset.order_by("created_at").first()

    if role == "DOCTOR":
        from doctors.models import DoctorProfile

        queryset = DoctorProfile.objects.all()
        if email:
            profile = queryset.filter(email__iexact=email).first()
            if profile:
                return profile
        return queryset.order_by("created_at").first()

    return None


def get_actor_from_cookie(request) -> DemoActor | None:
    token = request.COOKIES.get("grx_access_token")
    if not token:
        return None
    payload = verify_jwt_token(token)
    if not payload:
        return None

    role = payload.get("role", "PATIENT")
    email = payload.get("email", "")
    user_id = payload.get("user_id")

    profile_id = None
    display_name = email

    try:
        from accounts.models import PlatformUser
        user = PlatformUser.objects.filter(id=user_id).first()
        if user:
            role = user.role
            email = user.email
            if user.role == "PATIENT" and user.linked_patient:
                profile_id = user.linked_patient.id
                display_name = user.linked_patient.full_name
            elif user.role == "DOCTOR" and user.linked_doctor:
                profile_id = user.linked_doctor.id
                display_name = user.linked_doctor.full_name
            elif user.role == "RECEPTIONIST":
                try:
                    staff = user.clinic_staff
                except ObjectDoesNotExist:
                    staff = _resolve_staff(email)
                if staff is not None:
                    return _staff_actor(staff)
                display_name = email
            elif user.role == "SUPER_ADMIN":
                display_name = SUPER_ADMIN_DISPLAY_NAME
    except Exception:
        pass

    if not profile_id and role in {"PATIENT", "DOCTOR"}:
        try:
            profile = _resolve_profile(role, email)
            if profile:
                profile_id = profile.id
                display_name = profile.full_name
        except Exception:
            pass

    return DemoActor(
        role=role,
        profile_id=profile_id,
        email=email,
        display_name=display_name,
    )


def get_actor_context(request) -> DemoActor:
    cookie_actor = get_actor_from_cookie(request)
    if cookie_actor is not None:
        return cookie_actor

    if not getattr(settings, 'DEBUG', True):
        raise AuthenticationFailed('Authentication credentials were not provided.')

    raw_role = (request.headers.get("X-Demo-Role") or "PATIENT").strip().upper()
    role = raw_role if raw_role in VALID_ROLES else "PATIENT"
    email = _canonical_demo_email(
        (request.headers.get("X-Demo-User-Email") or "").strip().lower()
    )

    if role == "SUPER_ADMIN":
        return _fallback_actor(role, email)

    if role == "RECEPTIONIST":
        try:
            staff = _resolve_staff(email)
        except (OperationalError, ObjectDoesNotExist, DatabaseError):
            staff = None
        if staff is not None:
            return _staff_actor(staff)
        return _fallback_actor(role, email)

    try:
        profile = _resolve_profile(role, email)
    except (OperationalError, ObjectDoesNotExist, DatabaseError):
        profile = None

    if profile is None:
        return _fallback_actor(role, email)

    return _profile_actor(role, profile)


class DevHeaderAuthentication(BaseAuthentication):
    """Dual-mode authentication: checks HttpOnly JWT cookie first, then headers if DEBUG=True."""

    PUBLIC_AUTH_PATHS = {
        '/api/auth/register/',
        '/api/auth/login/',
        '/api/auth/demo-login/',
        '/api/auth/otp/request/',
        '/api/auth/otp/verify/',
    }

    def authenticate(self, request):
        if request.path in self.PUBLIC_AUTH_PATHS:
            request.demo_actor = None
            return None
        try:
            request.demo_actor = get_actor_context(request)
        except AuthenticationFailed:
            if getattr(settings, 'DEBUG', True):
                request.demo_actor = _fallback_actor("PATIENT", "")
            else:
                raise
        return None

    def authenticate_header(self, request):
        return "Bearer"
