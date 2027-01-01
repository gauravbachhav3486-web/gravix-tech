"""Authentication views for login, registration, demo login, session restore, and logout."""

from __future__ import annotations

import hmac
import secrets
import time

from django.conf import settings
from django.core.cache import cache
from django.core.exceptions import ObjectDoesNotExist, ValidationError
from django.db import IntegrityError, transaction
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from GravixHealth.auth import _canonical_demo_email, get_actor_context
from GravixHealth.jwt_utils import generate_jwt_token
from accounts.models import PlatformUser
from accounts.notifications import notification_queryset_for_actor
from accounts.serializers import NotificationSerializer
from accounts.services import ensure_patient_for_mobile, normalize_indian_mobile
from doctors.models import (
    COUNCIL_REG_DUPLICATE_MESSAGE,
    ClinicWorkspace,
    DoctorProfile,
)
from patients.models import PatientProfile
from super_admin.services import record_audit_log

OTP_TTL_SECONDS = 300
OTP_MAX_ATTEMPTS = 3
OTP_CACHE_PREFIX = 'otp:'


def _otp_cache_key(phone_number: str) -> str:
    return f'{OTP_CACHE_PREFIX}{phone_number}'



def _set_jwt_cookie(response: Response, token: str):
    secure_flag = not getattr(settings, 'DEBUG', True)
    response.set_cookie(
        key='grx_access_token',
        value=token,
        httponly=True,
        samesite='Lax',
        secure=secure_flag,
        max_age=86400,
        path='/',
    )


def _session_payload(user: PlatformUser) -> dict:
    display_name = user.email
    profile_id = ''
    payload = {}
    if user.role == 'PATIENT' and user.linked_patient:
        display_name = user.linked_patient.full_name
        profile_id = str(user.linked_patient.id)
    elif user.role == 'DOCTOR' and user.linked_doctor:
        display_name = user.linked_doctor.full_name
        profile_id = str(user.linked_doctor.id)
    elif user.role == 'RECEPTIONIST':
        try:
            staff = user.clinic_staff
        except ObjectDoesNotExist:
            staff = None
        if staff is not None:
            display_name = staff.staff_name
            payload.update(
                {
                    'staff_name': staff.staff_name,
                    'clinic_name': staff.clinic_workspace.clinic_name,
                    'clinic_slug': staff.clinic_workspace.slug,
                }
            )
    elif user.role == 'SUPER_ADMIN':
        display_name = 'Platform Admin'

    return {
        'success': True,
        'email': user.email,
        'role': user.role,
        'display_name': display_name,
        'profile_id': profile_id,
        **payload,
    }


class RegisterView(APIView):
    permission_classes = [AllowAny]

    @transaction.atomic
    def post(self, request):
        data = request.data or {}
        email = (data.get('email') or '').strip().lower()
        password = data.get('password') or ''
        role = (data.get('role') or 'PATIENT').strip().upper()
        full_name = (data.get('full_name') or '').strip()

        if role == 'SUPER_ADMIN':
            return Response(
                {'detail': 'Super Admin registration is strictly prohibited.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        if role not in {'PATIENT', 'DOCTOR'}:
            return Response(
                {'detail': 'Invalid role. Choose PATIENT or DOCTOR.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not email or not password or not full_name:
            return Response(
                {'detail': 'Email, password, and full_name are required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if PlatformUser.objects.filter(email__iexact=email).exists():
            return Response(
                {'detail': 'A user with this email already exists.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        patient = None
        doctor = None

        if role == 'PATIENT':
            patient = PatientProfile.objects.create(
                email=email,
                full_name=full_name,
                phone=data.get('phone', '9000000101'),
                blood_group=data.get('blood_group', 'O+'),
                critical_allergies=data.get('critical_allergies', 'None'),
            )
        elif role == 'DOCTOR':
            council_reg_no = (
                data.get('council_reg_no') or 'MMC-2026-9999'
            ).strip()
            duplicate_response = {
                'detail': COUNCIL_REG_DUPLICATE_MESSAGE,
                'council_reg_no': [COUNCIL_REG_DUPLICATE_MESSAGE],
            }
            if DoctorProfile.objects.filter(
                council_reg_no__iexact=council_reg_no
            ).exists():
                return Response(
                    duplicate_response,
                    status=status.HTTP_400_BAD_REQUEST,
                )
            try:
                doctor = DoctorProfile.objects.create(
                    email=email,
                    full_name=full_name,
                    medical_system=data.get('medical_system', 'ALLOPATHY'),
                    specialty=data.get('specialty', 'General Physician'),
                    qualification=(data.get('qualification') or '').strip()[:150],
                    council_reg_no=council_reg_no,
                    consultation_fee=data.get('consultation_fee', '300.00'),
                    verification_status=DoctorProfile.VerificationStatus.PENDING,
                )
            except (ValidationError, IntegrityError):
                return Response(
                    duplicate_response,
                    status=status.HTTP_400_BAD_REQUEST,
                )

        user = PlatformUser(
            email=email,
            role=role,
            linked_patient=patient,
            linked_doctor=doctor,
        )
        user.set_password(password)
        user.save()

        if role == 'DOCTOR' and doctor is not None:
            clinic_name = (data.get('clinic_name') or '').strip()[:160]
            clinic_address = (data.get('address') or '').strip()
            clinic_state = (data.get('state') or '').strip()[:100]
            clinic_district = (data.get('district') or '').strip()[:100]
            clinic_taluka = (data.get('taluka') or '').strip()[:100]
            clinic_city = (data.get('city') or '').strip()[:100]
            clinic_maps_url = (data.get('google_maps_url') or '').strip()
            if not clinic_maps_url.lower().startswith(
                ('http://', 'https://')
            ):
                clinic_maps_url = ''
            clinic_maps_url = clinic_maps_url[:500]
            if any(
                (
                    clinic_name,
                    clinic_address,
                    clinic_state,
                    clinic_district,
                    clinic_taluka,
                    clinic_city,
                    clinic_maps_url,
                )
            ):
                ClinicWorkspace.objects.create(
                    doctor=doctor,
                    clinic_name=clinic_name or f'{full_name} Clinic'[:160],
                    address=clinic_address,
                    state=clinic_state or 'Maharashtra',
                    district=clinic_district,
                    taluka=clinic_taluka,
                    city=clinic_city,
                    google_maps_url=clinic_maps_url,
                )

        token = generate_jwt_token(user.id, user.email, user.role)
        record_audit_log(
            email,
            role,
            'USER_REGISTERED',
            'PlatformUser',
            {'email': email, 'role': role},
        )

        response = Response(
            {
                'success': True,
                'email': user.email,
                'role': user.role,
                'display_name': full_name,
                'profile_id': str(patient.id if patient else (doctor.id if doctor else '')),
            },
            status=status.HTTP_201_CREATED,
        )
        _set_jwt_cookie(response, token)
        return response


class LoginView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'login'

    def post(self, request):
        data = request.data or {}
        email = (data.get('email') or '').strip().lower()
        password = data.get('password') or ''

        if not email or not password:
            return Response(
                {'detail': 'Email and password are required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        user = PlatformUser.objects.filter(email__iexact=email).first()
        if not user or not user.check_password(password):
            return Response(
                {'detail': 'Invalid email or password.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not user.is_active:
            return Response(
                {'detail': 'This account has been suspended.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        token = generate_jwt_token(user.id, user.email, user.role)
        record_audit_log(
            user.email,
            user.role,
            'USER_LOGGED_IN',
            'PlatformUser',
            {'email': user.email, 'role': user.role},
        )

        response = Response(_session_payload(user), status=status.HTTP_200_OK)
        _set_jwt_cookie(response, token)
        return response


class DemoLoginView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        if not getattr(settings, 'DEBUG', True):
            return Response(
                {'detail': 'Demo login is strictly disabled in production mode.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        data = request.data or {}
        email = _canonical_demo_email(
            (data.get('email') or 'aarav.kulkarni@demo.gravix').strip().lower()
        )

        # Map demo email to platform user
        user = PlatformUser.objects.filter(email__iexact=email).first()
        if not user:
            # Try matching part or create on the fly for seamless demo
            if 'reception' in email:
                user = PlatformUser.objects.filter(email__icontains='reception').first()
            elif 'patil' in email:
                user = PlatformUser.objects.filter(email__icontains='patil').first()
            elif 'kulkarni' in email:
                user = PlatformUser.objects.filter(email__icontains='aarav').first()
            elif 'admin' in email:
                user = PlatformUser.objects.filter(email__icontains='admin').first()
            else:
                user = PlatformUser.objects.first()

        if not user:
            return Response(
                {'detail': 'Demo user not found. Please run seed_synthetic_data.'},
                status=status.HTTP_404_NOT_FOUND,
            )

        token = generate_jwt_token(user.id, user.email, user.role)
        response = Response(_session_payload(user), status=status.HTTP_200_OK)
        _set_jwt_cookie(response, token)
        return response


class MeView(APIView):
    def get(self, request):
        actor = getattr(request, 'demo_actor', None)
        if not actor or not actor.get('email'):
            return Response(
                {'detail': 'Not authenticated.'},
                status=status.HTTP_401_UNAUTHORIZED,
            )
        payload = {
            'authenticated': True,
            'email': actor.get('email'),
            'role': actor.get('role'),
            'display_name': actor.get('display_name'),
            'profile_id': str(actor.get('profile_id') or ''),
        }
        for key in ('clinic_name', 'clinic_slug', 'staff_name'):
            if actor.get(key):
                payload[key] = actor.get(key)
        return Response(payload, status=status.HTTP_200_OK)


class LogoutView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        response = Response({'success': True, 'detail': 'Logged out successfully.'}, status=status.HTTP_200_OK)
        response.delete_cookie('grx_access_token', path='/')
        return response


class OTPRequestView(APIView):
    """Issue a short-lived, single-use 6-digit OTP for patient mobile login."""

    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'otp_request'

    def post(self, request):
        data = request.data or {}
        raw_phone = (
            data.get('phone_number')
            or data.get('phone')
            or data.get('mobile')
            or ''
        )
        phone_number = normalize_indian_mobile(raw_phone)
        if phone_number is None:
            return Response(
                {'detail': 'Enter a valid 10-digit Indian mobile number.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        user = PlatformUser.objects.filter(phone_number=phone_number).first()
        if user is not None and user.role != PlatformUser.Role.PATIENT:
            return Response(
                {
                    'detail': (
                        'Mobile OTP login is available only for patient '
                        'accounts.'
                    ),
                },
                status=status.HTTP_403_FORBIDDEN,
            )

        debug_enabled = getattr(settings, 'DEBUG', True)
        code = '123456' if debug_enabled else f'{secrets.randbelow(1000000):06d}'
        cache.set(
            _otp_cache_key(phone_number),
            {
                'otp': code,
                'attempts': 0,
                'expires_at': time.time() + OTP_TTL_SECONDS,
            },
            timeout=OTP_TTL_SECONDS,
        )

        payload: dict = {
            'success': True,
            'expires_in': OTP_TTL_SECONDS,
            'phone_number': phone_number,
        }
        if debug_enabled:
            payload['demo_otp_hint'] = code
            payload['dev_otp'] = code
        return Response(payload, status=status.HTTP_200_OK)


class OTPVerifyView(APIView):
    """Verify a single-use patient OTP and issue the HttpOnly JWT session cookie."""

    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'otp_verify'

    def post(self, request):
        data = request.data or {}
        raw_phone = (
            data.get('phone_number')
            or data.get('phone')
            or data.get('mobile')
            or ''
        )
        phone_number = normalize_indian_mobile(raw_phone)
        if phone_number is None:
            return Response(
                {'detail': 'Enter a valid 10-digit Indian mobile number.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        code = str(
            data.get('otp')
            or data.get('otp_code')
            or data.get('code')
            or ''
        ).strip()
        if not code:
            return Response(
                {'detail': 'Enter the 6-digit OTP sent to your mobile.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        user = PlatformUser.objects.filter(phone_number=phone_number).first()
        if user is not None and user.role != PlatformUser.Role.PATIENT:
            return Response(
                {
                    'detail': (
                        'Mobile OTP login is available only for patient '
                        'accounts.'
                    ),
                },
                status=status.HTTP_403_FORBIDDEN,
            )

        cache_key = _otp_cache_key(phone_number)
        stored = cache.get(cache_key)
        if stored is None:
            return Response(
                {
                    'detail': (
                        'OTP expired or not requested. Please request a new '
                        'OTP.'
                    ),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        if isinstance(stored, dict):
            stored_otp = str(stored.get('otp', ''))
            attempts = int(stored.get('attempts', 0) or 0)
            expires_at = float(stored.get('expires_at') or 0)
        else:
            stored_otp = str(stored)
            attempts = 0
            expires_at = 0.0

        if not hmac.compare_digest(stored_otp, code):
            attempts += 1
            if attempts >= OTP_MAX_ATTEMPTS:
                cache.delete(cache_key)
                return Response(
                    {'detail': 'OTP invalidated after 3 failed attempts'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            remaining = max(1, int(expires_at - time.time())) if expires_at else OTP_TTL_SECONDS
            cache.set(
                cache_key,
                {
                    'otp': stored_otp,
                    'attempts': attempts,
                    'expires_at': expires_at or (time.time() + remaining),
                },
                timeout=remaining,
            )
            return Response(
                {'detail': 'Invalid OTP.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        cache.delete(cache_key)

        if user is None:
            user, _ = ensure_patient_for_mobile(phone_number)

        token = generate_jwt_token(user.id, user.email, user.role)
        record_audit_log(
            user.email,
            user.role,
            'USER_OTP_LOGIN',
            'PlatformUser',
            {
                'email': user.email,
                'role': user.role,
                'phone_number': phone_number,
            },
        )

        response = Response(
            {**_session_payload(user), 'phone_number': phone_number},
            status=status.HTTP_200_OK,
        )
        _set_jwt_cookie(response, token)
        return response


class NotificationListView(APIView):
    """Return strictly role-scoped structured notifications for the active actor."""

    def get(self, request):
        actor = get_actor_context(request)
        queryset = notification_queryset_for_actor(actor, request).order_by('-created_at')[:50]
        payload = NotificationSerializer(queryset, many=True).data
        return Response(
            {
                'success': True,
                'role': actor.get('role'),
                'notifications': payload,
                'unread_count': sum(1 for item in payload if not item['is_read']),
            },
            status=status.HTTP_200_OK,
        )


class NotificationReadAllView(APIView):
    """Mark only the active actor's scoped notifications as read."""

    def post(self, request):
        actor = get_actor_context(request)
        notification_queryset_for_actor(actor, request).update(is_read=True)
        queryset = notification_queryset_for_actor(actor, request).order_by('-created_at')[:50]
        payload = NotificationSerializer(queryset, many=True).data
        return Response(
            {
                'success': True,
                'role': actor.get('role'),
                'notifications': payload,
                'unread_count': 0,
            },
            status=status.HTTP_200_OK,
        )

