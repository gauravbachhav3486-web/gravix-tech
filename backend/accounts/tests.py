"""Automated security tests for production authentication and cookie sessions."""

from __future__ import annotations

from django.core.cache import cache
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from accounts.models import PlatformUser
from accounts.services import normalize_indian_mobile
from doctors.models import ClinicWorkspace
from patients.models import PatientProfile


@override_settings(DEBUG=True)
class MobileOTPTests(TestCase):
    """10-digit patient mobile OTP login: normalisation, single use, locks, limits."""

    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.aarav_patient = PatientProfile.objects.create(
            full_name='Aarav Kulkarni',
            email='aarav.kulkarni@demo.gravix',
            phone='9823011223',
            blood_group='A+',
            critical_allergies='Penicillin',
        )
        self.aarav_user = PlatformUser(
            email='aarav.kulkarni@demo.gravix',
            role=PlatformUser.Role.PATIENT,
            linked_patient=self.aarav_patient,
            phone_number='9823011223',
        )
        self.aarav_user.set_password('GravixDemo@2026')
        self.aarav_user.save()

    def _request_otp(self, phone_number: str):
        return self.client.post(
            '/api/auth/otp/request/',
            {'phone_number': phone_number},
            format='json',
        )

    def _verify_otp(self, phone_number: str, otp: str):
        return self.client.post(
            '/api/auth/otp/verify/',
            {'phone_number': phone_number, 'otp': otp},
            format='json',
        )

    def test_normalisation_and_existing_patient_login_sets_httponly_cookie(self):
        self.assertEqual(normalize_indian_mobile('+91 98230-11223'), '9823011223')
        self.assertEqual(normalize_indian_mobile('098230 11223'), '9823011223')
        self.assertEqual(normalize_indian_mobile('0091-9823011223'), '9823011223')
        self.assertIsNone(normalize_indian_mobile('12345'))
        self.assertIsNone(normalize_indian_mobile('5823011223'))

        request = self._request_otp('+91 98230-11223')
        self.assertEqual(request.status_code, 200)
        self.assertEqual(request.data['demo_otp_hint'], '123456')
        self.assertEqual(request.data['expires_in'], 300)
        cached = cache.get('otp:9823011223')
        self.assertEqual(cached['attempts'], 0)

        verify = self._verify_otp('098230 11223', '123456')
        self.assertEqual(verify.status_code, 200)
        self.assertEqual(verify.data['role'], 'PATIENT')
        self.assertEqual(verify.data['display_name'], 'Aarav Kulkarni')
        self.assertEqual(verify.data['profile_id'], str(self.aarav_patient.id))

        cookie = verify.cookies.get('grx_access_token')
        self.assertIsNotNone(cookie)
        self.assertTrue(cookie['httponly'])
        self.assertEqual(cookie['samesite'], 'Lax')
        self.assertIsNone(cache.get('otp:9823011223'))

    def test_verified_otp_cannot_be_replayed(self):
        self.assertEqual(self._request_otp('9823011223').status_code, 200)
        first = self._verify_otp('9823011223', '123456')
        self.assertEqual(first.status_code, 200)

        replay = self._verify_otp('9823011223', '123456')
        self.assertEqual(replay.status_code, 400)

    def test_three_wrong_attempts_invalidate_the_otp(self):
        self.assertEqual(self._request_otp('9823011223').status_code, 200)

        first = self._verify_otp('9823011223', '000000')
        second = self._verify_otp('9823011223', '111111')
        third = self._verify_otp('9823011223', '222222')
        self.assertEqual(first.status_code, 400)
        self.assertEqual(second.status_code, 400)
        self.assertEqual(third.status_code, 400)
        self.assertIn('invalidated', str(third.data['detail']).lower())

        self.assertIsNone(cache.get('otp:9823011223'))
        self.assertEqual(self._verify_otp('9823011223', '123456').status_code, 400)

    def test_new_mobile_auto_creates_patient_profile(self):
        phone = '9876500001'
        self.assertFalse(PlatformUser.objects.filter(phone_number=phone).exists())
        self.assertEqual(self._request_otp(phone).status_code, 200)

        verify = self._verify_otp(phone, '123456')
        self.assertEqual(verify.status_code, 200)
        self.assertEqual(verify.data['role'], 'PATIENT')

        user = PlatformUser.objects.get(phone_number=phone)
        self.assertEqual(user.role, PlatformUser.Role.PATIENT)
        self.assertIsNotNone(user.linked_patient)
        self.assertEqual(user.linked_patient.phone, phone)

    def test_otp_request_rate_limit_returns_429(self):
        for _ in range(5):
            self.assertEqual(self._request_otp('9823011223').status_code, 200)
        blocked = self._request_otp('9823011223')
        self.assertEqual(blocked.status_code, 429)

    def test_doctor_mobile_is_rejected_with_403(self):
        PlatformUser.objects.create(
            email='doctor.mobile@demo.gravix',
            role=PlatformUser.Role.DOCTOR,
            phone_number='9823099999',
            password_hash='!',
        )
        self.assertEqual(self._request_otp('9823099999').status_code, 403)



class AuthSecurityTests(TestCase):
    def setUp(self):
        self.client = APIClient()

    def test_super_admin_registration_blocked_403(self):
        """1. Registering with role="SUPER_ADMIN" is blocked with 403 Forbidden."""
        response = self.client.post(
            '/api/auth/register/',
            {
                'email': 'evil.admin@demo.gravix',
                'password': 'Password123!',
                'role': 'SUPER_ADMIN',
                'full_name': 'Evil Admin',
            },
            format='json',
        )
        self.assertEqual(response.status_code, 403)
        self.assertFalse(PlatformUser.objects.filter(email='evil.admin@demo.gravix').exists())

    def test_login_sets_httponly_cookie_me_and_logout(self):
        """2. Login sets HttpOnly grx_access_token cookie, GET /api/auth/me/ returns user, logout clears it."""
        reg = self.client.post(
            '/api/auth/register/',
            {
                'email': 'new.patient@demo.gravix',
                'password': 'SecurePassword123',
                'role': 'PATIENT',
                'full_name': 'New Patient',
            },
            format='json',
        )
        self.assertEqual(reg.status_code, 201)
        self.assertIn('grx_access_token', self.client.cookies)

        me = self.client.get('/api/auth/me/')
        self.assertEqual(me.status_code, 200)
        self.assertEqual(me.data['email'], 'new.patient@demo.gravix')
        self.assertEqual(me.data['role'], 'PATIENT')

        logout = self.client.post('/api/auth/logout/')
        self.assertEqual(logout.status_code, 200)

        me_after = self.client.get('/api/auth/me/')
        self.assertEqual(me_after.status_code, 401)

    def test_login_rate_limiting_429(self):
        """3. Sending >5 rapid login attempts triggers 429 Too Many Requests."""
        for _ in range(5):
            self.client.post(
                '/api/auth/login/',
                {
                    'email': 'wrong@demo.gravix',
                    'password': 'badpassword',
                },
                format='json',
            )
        sixth = self.client.post(
            '/api/auth/login/',
            {
                'email': 'wrong@demo.gravix',
                'password': 'badpassword',
            },
            format='json',
        )
        self.assertEqual(sixth.status_code, 429)

    def test_demo_login_disabled_in_production_403(self):
        """4. POST /api/auth/demo-login/ returns 403 Forbidden when DEBUG=False."""
        with self.settings(DEBUG=False):
            response = self.client.post(
                '/api/auth/demo-login/',
                {'email': 'aarav.kulkarni@demo.gravix'},
                format='json',
            )
            self.assertEqual(response.status_code, 403)

    def test_doctor_claim_registration_creates_clinic_workspace(self):
        response = self.client.post(
            '/api/auth/register/',
            {
                'email': 'claim.doctor@demo.gravix',
                'password': 'SecurePassword123!',
                'role': 'DOCTOR',
                'full_name': 'Dr. Claim Test',
                'medical_system': 'AYURVEDA',
                'specialty': 'Ayurvedic Physician',
                'council_reg_no': 'MMC-2026-8811',
                'clinic_name': 'Shree Ayurveda Clinic',
                'address': 'Main Road, Malegaon',
                'state': 'Maharashtra',
                'district': 'Nashik',
                'taluka': 'Malegaon',
                'city': 'Malegaon',
                'google_maps_url': 'https://maps.google.com/?q=Malegaon',
            },
            format='json',
        )
        self.assertEqual(response.status_code, 201)
        workspace = ClinicWorkspace.objects.get(
            doctor__email='claim.doctor@demo.gravix'
        )
        self.assertEqual(workspace.clinic_name, 'Shree Ayurveda Clinic')
        self.assertEqual(workspace.address, 'Main Road, Malegaon')
        self.assertEqual(workspace.state, 'Maharashtra')
        self.assertEqual(workspace.district, 'Nashik')
        self.assertEqual(workspace.taluka, 'Malegaon')
        self.assertEqual(workspace.city, 'Malegaon')
        self.assertEqual(
            workspace.google_maps_url,
            'https://maps.google.com/?q=Malegaon',
        )
