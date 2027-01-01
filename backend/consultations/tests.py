import io
import json
import shutil
import tempfile
from datetime import timedelta

from django.core.cache import cache
from django.core.exceptions import PermissionDenied
from django.core.management import call_command
from django.db import connection
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from doctors.models import DoctorProfile
from patients.models import PatientProfile
from reports_ai.models import AdvisedLabTest
from super_admin.models import AuditLog

from .models import (
    ConsultationSlot,
    DigitalPrescription,
    EmergencyAccessSession,
    doctor_token_prefix,
)
from .services import verify_rx_integrity


TEST_MEDIA_ROOT = tempfile.mkdtemp(prefix='gravix-consultations-media-')


def _client(role, email):
    client = APIClient()
    client.credentials(
        HTTP_X_DEMO_ROLE=role,
        HTTP_X_DEMO_USER_EMAIL=email,
    )
    return client


@override_settings(MEDIA_ROOT=TEST_MEDIA_ROOT, DEBUG=True)
class ConsultationPhase5Tests(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command('seed_synthetic_data', stdout=io.StringIO())
        cls.aarav = PatientProfile.objects.get(
            email='aarav.kulkarni@gravixhealth.demo'
        )
        cls.meera = PatientProfile.objects.get(
            email='meera.joshi@gravixhealth.demo'
        )
        cls.patil = DoctorProfile.objects.get(
            email='dr.patil@gravixhealth.demo'
        )
        cls.kulkarni = DoctorProfile.objects.get(
            email='dr.kulkarni@gravixhealth.demo'
        )
        cls.rx = DigitalPrescription.objects.get(rx_code='GRX-RX-2026-0142')
        cls.scheduled_slot = ConsultationSlot.objects.filter(
            patient=cls.aarav,
            doctor=cls.patil,
            booking_mode=ConsultationSlot.BookingMode.SCHEDULED_AUDIO,
        ).first()
        cls.walkin_slot = ConsultationSlot.objects.filter(
            patient=cls.meera,
            doctor=cls.patil,
            booking_mode=ConsultationSlot.BookingMode.CLINIC_QR_WALKIN,
        ).first()

    def setUp(self):
        cache.clear()

    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(TEST_MEDIA_ROOT, ignore_errors=True)

    def test_issued_prescription_is_immutable(self):
        rx = self.rx
        rx.medicines = [{'medicine': 'Tampered medicine'}]

        with self.assertRaises(PermissionDenied):
            rx.save()
        with self.assertRaises(PermissionDenied):
            rx.delete()
        with self.assertRaises(PermissionDenied):
            DigitalPrescription.objects.filter(pk=rx.pk).update(
                medical_system=DigitalPrescription.MedicalSystem.ALLOPATHY
            )
        with self.assertRaises(PermissionDenied):
            DigitalPrescription.objects.filter(pk=rx.pk).delete()

        rx.refresh_from_db()
        self.assertTrue(verify_rx_integrity(rx))

    def test_public_qr_verification_detects_signature_and_medicine_tampering(self):
        client = APIClient()
        url = f'/api/consultations/prescriptions/verify/{self.rx.rx_code}/'

        authentic = client.get(url)
        self.assertEqual(authentic.status_code, 200)
        self.assertTrue(authentic.data['valid'])
        self.assertEqual(authentic.data['status'], 'VERIFIED')
        self.assertEqual(authentic.data['doctor_name'], self.patil.full_name)

        original_signature = self.rx.hmac_signature
        with connection.cursor() as cursor:
            cursor.execute(
                'UPDATE consultations_digital_prescription '
                'SET hmac_signature = %s WHERE id = %s',
                ['0' * 64, self.rx.pk.hex],
            )
        signature_tampered = client.get(url)
        self.assertFalse(signature_tampered.data['valid'])
        self.assertEqual(signature_tampered.data['status'], 'TAMPERED')

        with connection.cursor() as cursor:
            cursor.execute(
                'UPDATE consultations_digital_prescription '
                'SET hmac_signature = %s WHERE id = %s',
                [original_signature, self.rx.pk.hex],
            )
            cursor.execute(
                'UPDATE consultations_digital_prescription '
                'SET medicines = %s WHERE id = %s',
                [json.dumps([{'medicine': 'Tampered medicine'}]), self.rx.pk.hex],
            )
        medicine_tampered = client.get(url)
        self.assertFalse(medicine_tampered.data['valid'])
        self.assertEqual(medicine_tampered.data['status'], 'TAMPERED')

    def test_unconsented_doctor_cannot_issue_prescription(self):
        client = _client('DOCTOR', self.kulkarni.email)
        response = client.post(
            '/api/consultations/prescriptions/issue/',
            {
                'patient_id': str(self.aarav.id),
                'medical_system': 'HOMEOPATHY',
                'symptoms': ['Fatigue'],
                'medicines': [{'medicine': 'Synthetic remedy'}],
            },
            format='json',
        )
        self.assertEqual(response.status_code, 403)

    def test_empty_prescription_is_rejected(self):
        client = _client('DOCTOR', self.patil.email)
        response = client.post(
            '/api/consultations/prescriptions/issue/',
            {
                'patient_id': str(self.aarav.id),
                'medical_system': 'ALLOPATHY',
                'symptoms': [],
                'medicines': [],
            },
            format='json',
        )
        self.assertEqual(response.status_code, 400)

    def test_consented_doctor_issues_signed_prescription_and_advised_test(self):
        client = _client('DOCTOR', self.patil.email)
        response = client.post(
            '/api/consultations/prescriptions/issue/',
            {
                'patient_id': str(self.aarav.id),
                'consultation_id': str(self.scheduled_slot.id),
                'medical_system': 'ORTHO',
                'symptoms': ['Knee pain'],
                'medicines': [
                    {
                        'medicine': 'Ibuprofen 400 mg',
                        'dosage': '1-0-1',
                        'days': 3,
                    }
                ],
                'advised_tests': ['CBC Blood Test'],
                'clinical_notes': 'Synthetic clinical note.',
            },
            format='json',
        )
        self.assertEqual(response.status_code, 201)
        self.assertTrue(response.data['is_signature_valid'])
        self.assertTrue(response.data['is_locked'])

        rx = DigitalPrescription.objects.get(pk=response.data['id'])
        self.assertTrue(verify_rx_integrity(rx))
        self.assertTrue(
            AdvisedLabTest.objects.filter(
                patient=self.aarav,
                doctor=self.patil,
                test_name='CBC Blood Test',
            ).exists()
        )
        self.assertTrue(
            AuditLog.objects.filter(
                action_type='PRESCRIPTION_ISSUED',
                target_resource_type='DigitalPrescription',
            ).exists()
        )

    def test_sequential_rx_codes_are_unique(self):
        client = _client('DOCTOR', self.patil.email)
        payload = {
            'patient_id': str(self.aarav.id),
            'medical_system': 'ALLOPATHY',
            'symptoms': ['Sequential test symptom'],
            'medicines': [{'medicine': 'Synthetic remedy A'}],
        }
        first = client.post(
            '/api/consultations/prescriptions/issue/',
            payload,
            format='json',
        )
        second = client.post(
            '/api/consultations/prescriptions/issue/',
            payload,
            format='json',
        )
        self.assertEqual(first.status_code, 201)
        self.assertEqual(second.status_code, 201)
        self.assertNotEqual(first.data['rx_code'], second.data['rx_code'])
        self.assertEqual(first.data['rx_code'].rsplit('-', 1)[1], '0143')
        self.assertEqual(second.data['rx_code'].rsplit('-', 1)[1], '0144')

    def test_prescription_pdf_is_scoped_to_owner_and_consented_doctor(self):
        url = f'/api/consultations/prescriptions/{self.rx.id}/pdf/'

        patient_response = _client('PATIENT', self.aarav.email).get(url)
        self.assertEqual(patient_response.status_code, 200)
        self.assertEqual(patient_response['Content-Type'], 'application/pdf')
        self.assertTrue(patient_response.content.startswith(b'%PDF-1.4'))

        doctor_response = _client('DOCTOR', self.patil.email).get(url)
        self.assertEqual(doctor_response.status_code, 200)

        self.assertEqual(
            _client('DOCTOR', self.kulkarni.email).get(url).status_code,
            403,
        )
        self.assertEqual(
            _client('PATIENT', self.meera.email).get(url).status_code,
            403,
        )
        self.assertEqual(
            _client(
                'SUPER_ADMIN',
                'admin@gravixhealth.demo',
            ).get(url).status_code,
            403,
        )

    def test_emergency_gate_scope_audit_and_expiry(self):
        client = APIClient()
        url = '/api/consultations/emergency/GRX-EMG-AARAV-2026/unlock/'
        expected_fields = {
            'blood_group',
            'critical_allergies',
            'emergency_contact_name',
            'emergency_contact_phone',
            'expires_at',
        }

        missing_reason = client.post(
            url,
            {'responder_name': 'Paramedic R. Rao'},
            format='json',
        )
        self.assertEqual(missing_reason.status_code, 400)
        self.assertFalse(EmergencyAccessSession.objects.exists())

        invalid_reason = client.post(
            url,
            {
                'responder_name': 'Paramedic R. Rao',
                'emergency_reason': 'CURIOSITY',
            },
            format='json',
        )
        self.assertEqual(invalid_reason.status_code, 400)

        unlocked = client.post(
            url,
            {
                'responder_name': 'Paramedic R. Rao',
                'emergency_reason': 'AMBULANCE_TRAUMA',
            },
            format='json',
        )
        self.assertEqual(unlocked.status_code, 201)
        self.assertEqual(set(unlocked.data.keys()), expected_fields)
        self.assertEqual(unlocked.data['blood_group'], 'O+')
        self.assertEqual(unlocked.data['critical_allergies'], 'Penicillin')
        self.assertNotIn('medical_reports', unlocked.data)
        self.assertNotIn('prescriptions', unlocked.data)

        session = EmergencyAccessSession.objects.get()
        self.assertEqual(
            int((session.expires_at - session.unlocked_at).total_seconds()),
            900,
        )
        self.assertTrue(
            AuditLog.objects.filter(
                action_type='EMERGENCY_PROFILE_UNLOCKED',
                target_resource_type='EmergencyAccessSession',
            ).exists()
        )

        session_url = f'/api/consultations/emergency/session/{session.id}/'
        active = client.get(session_url)
        self.assertEqual(active.status_code, 200)
        self.assertEqual(set(active.data.keys()), expected_fields)

        session.expires_at = timezone.now() - timedelta(seconds=1)
        session.save(update_fields=['expires_at'])
        expired = client.get(session_url)
        self.assertEqual(expired.status_code, 410)

    def test_emergency_unlock_is_rate_limited_with_retry_after(self):
        client = APIClient()
        url = '/api/consultations/emergency/GRX-EMG-AARAV-2026/unlock/'
        payload = {
            'responder_name': 'Paramedic Rate Limit',
            'emergency_reason': 'AMBULANCE_TRAUMA',
        }

        for _ in range(10):
            allowed = client.post(url, payload, format='json')
            self.assertEqual(allowed.status_code, 201)

        throttled = client.post(url, payload, format='json')
        self.assertEqual(throttled.status_code, 429)
        self.assertIn('Retry-After', throttled.headers)
        self.assertGreater(int(throttled.headers['Retry-After']), 0)

    def test_prescription_verification_is_rate_limited(self):
        client = APIClient()
        url = f'/api/consultations/prescriptions/verify/{self.rx.rx_code}/'

        for _ in range(20):
            allowed = client.get(url)
            self.assertEqual(allowed.status_code, 200)

        throttled = client.get(url)
        self.assertEqual(throttled.status_code, 429)
        self.assertIn('Retry-After', throttled.headers)
        self.assertGreater(int(throttled.headers['Retry-After']), 0)

    def test_no_show_refunds_and_terminal_state_cannot_revert(self):
        client = _client('DOCTOR', self.patil.email)
        url = f'/api/consultations/{self.scheduled_slot.id}/status/'

        response = client.patch(url, {'status': 'NO_SHOW'}, format='json')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['payment_status'], 'REFUNDED')

        self.scheduled_slot.refresh_from_db()
        self.assertEqual(
            self.scheduled_slot.payment_status,
            ConsultationSlot.PaymentStatus.REFUNDED,
        )

        revert = client.patch(url, {'status': 'WAITING'}, format='json')
        self.assertEqual(revert.status_code, 400)

    def test_completed_settles_and_only_owning_doctor_can_update(self):
        url = f'/api/consultations/{self.walkin_slot.id}/status/'

        forbidden = _client('DOCTOR', self.kulkarni.email).patch(
            url,
            {'status': 'IN_CONSULT'},
            format='json',
        )
        self.assertEqual(forbidden.status_code, 403)

        patient_forbidden = _client('PATIENT', self.meera.email).patch(
            url,
            {'status': 'IN_CONSULT'},
            format='json',
        )
        self.assertEqual(patient_forbidden.status_code, 403)

        response = _client('DOCTOR', self.patil.email).patch(
            url,
            {'status': 'COMPLETED'},
            format='json',
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['payment_status'], 'SETTLED')

    def test_booking_sets_report_flag_and_queue_is_role_scoped(self):
        patient_client = _client('PATIENT', self.aarav.email)
        created = patient_client.post(
            '/api/consultations/book/',
            {
                'doctor_id': str(self.patil.id),
                'booking_mode': 'SCHEDULED_AUDIO',
                'slot_time': timezone.now().isoformat(),
                'duration_mins': 15,
            },
            format='json',
        )
        self.assertEqual(created.status_code, 201)
        self.assertTrue(created.data['has_uploaded_report'])
        self.assertEqual(created.data['consultation_mode'], 'IN_CLINIC')
        self.assertEqual(created.data['consultation_mode_label'], 'In-Clinic Visit')

        queue = patient_client.get('/api/consultations/queue/')
        self.assertEqual(queue.status_code, 200)
        self.assertGreaterEqual(len(queue.data), 2)

        doctor_queue = _client('DOCTOR', self.patil.email).get(
            '/api/consultations/queue/'
        )
        self.assertEqual(doctor_queue.status_code, 200)
        self.assertTrue(doctor_queue.data)

        admin_queue = _client(
            'SUPER_ADMIN',
            'admin@gravixhealth.demo',
        ).get('/api/consultations/queue/')
        self.assertEqual(admin_queue.status_code, 403)

    def test_doctor_token_prefix_uses_surname_or_falls_back_to_t(self):
        self.assertEqual(doctor_token_prefix(self.patil), 'P')
        self.assertEqual(doctor_token_prefix('Dr. A. Deshmukh'), 'D')
        self.assertEqual(doctor_token_prefix(self.patil.full_name), 'P')
        self.assertEqual(doctor_token_prefix('Dr. 123'), 'T')
        self.assertEqual(doctor_token_prefix(''), 'T')

    def _fresh_dr_patil(self):
        return DoctorProfile.objects.create(
            full_name='Dr. R. Patil',
            email='dr.r.patil.tokens@example.com',
            medical_system=DoctorProfile.MedicalSystem.ALLOPATHY,
            specialty='Orthopaedics',
            council_reg_no='MMC-TOKEN-TEST-01',
            consultation_fee=500,
            verification_status=(
                DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN
            ),
            is_active=True,
        )

    def test_two_consecutive_qr_scans_get_sequential_doctor_tokens(self):
        doctor = self._fresh_dr_patil()
        client = _client('PATIENT', self.aarav.email)
        payload = {
            'doctor_id': str(doctor.id),
            'booking_mode': 'CLINIC_QR_WALKIN',
            'duration_mins': 15,
        }

        first = client.post('/api/consultations/book/', payload, format='json')
        second = client.post('/api/consultations/book/', payload, format='json')

        self.assertEqual(first.status_code, 201)
        self.assertEqual(second.status_code, 201)
        self.assertEqual(first.data['token_number'], 'P-01')
        self.assertEqual(second.data['token_number'], 'P-02')
        self.assertEqual(
            list(
                ConsultationSlot.objects.filter(
                    doctor=doctor,
                    slot_time__date=timezone.localdate(),
                )
                .order_by('created_at')
                .values_list('token_number', flat=True)
            ),
            ['P-01', 'P-02'],
        )

    def test_standard_booking_shares_the_same_token_sequence(self):
        doctor = self._fresh_dr_patil()
        client = _client('PATIENT', self.aarav.email)

        booked = client.post(
            '/api/consultations/book/',
            {
                'doctor_id': str(doctor.id),
                'booking_mode': 'SCHEDULED_AUDIO',
                'slot_time': timezone.now().isoformat(),
                'duration_mins': 15,
            },
            format='json',
        )
        walkin = client.post(
            '/api/consultations/book/',
            {
                'doctor_id': str(doctor.id),
                'booking_mode': 'CLINIC_QR_WALKIN',
                'duration_mins': 15,
            },
            format='json',
        )

        self.assertEqual(booked.status_code, 201)
        self.assertEqual(walkin.status_code, 201)
        self.assertEqual(booked.data['token_number'], 'P-01')
        self.assertEqual(walkin.data['token_number'], 'P-02')

    def test_booking_accepts_tele_consult_consultation_mode(self):
        doctor = self._fresh_dr_patil()
        client = _client('PATIENT', self.aarav.email)

        response = client.post(
            '/api/consultations/book/',
            {
                'doctor_id': str(doctor.id),
                'booking_mode': 'SCHEDULED_AUDIO',
                'consultation_mode': 'TELE_CONSULT',
                'slot_time': timezone.now().isoformat(),
                'duration_mins': 15,
            },
            format='json',
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data['consultation_mode'], 'TELE_CONSULT')
        self.assertEqual(response.data['consultation_mode_label'], 'Tele-Consult')
        slot = ConsultationSlot.objects.get(pk=response.data['id'])
        self.assertEqual(
            slot.consultation_mode,
            ConsultationSlot.ConsultationMode.TELE_CONSULT,
        )

