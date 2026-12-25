import io
import shutil
import tempfile

from django.core.management import call_command
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from consultations.models import ConsultationSlot
from patients.models import PatientProfile

from .models import DoctorProfile


TEST_MEDIA_ROOT = tempfile.mkdtemp(prefix='gravix-clinic-media-')


def _client(role, email):
    client = APIClient()
    client.credentials(
        HTTP_X_DEMO_ROLE=role,
        HTTP_X_DEMO_USER_EMAIL=email,
    )
    return client


@override_settings(MEDIA_ROOT=TEST_MEDIA_ROOT, DEBUG=True)
class ClinicPortalTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command('seed_synthetic_data', stdout=io.StringIO())
        cls.aarav = PatientProfile.objects.get(
            email='aarav.kulkarni@gravixhealth.demo'
        )
        cls.patil = DoctorProfile.objects.get(
            email='dr.patil@gravixhealth.demo'
        )
        cls.deshpande = DoctorProfile.objects.get(
            email='dr.kavita.deshpande@gravixhealth.demo'
        )

    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(TEST_MEDIA_ROOT, ignore_errors=True)

    def test_public_clinic_page_returns_branding_and_staff(self):
        client = APIClient()
        response = client.get('/api/doctors/clinic/patil-orthopedic-clinic/')

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['clinic_name'], 'Patil Orthopaedic Clinic')
        self.assertEqual(response.data['slug'], 'patil-orthopedic-clinic')
        self.assertEqual(response.data['doctor']['full_name'], self.patil.full_name)
        self.assertEqual(response.data['doctor']['council_reg_no'], 'MMC-2019-4821')
        live_queue = response.data['live_queue']
        self.assertEqual(
            set(live_queue),
            {
                'date',
                'waiting_count',
                'in_consult_count',
                'completed_count',
                'next_token',
                'next_token_label',
                'estimated_wait_mins',
            },
        )
        self.assertGreaterEqual(live_queue['next_token'], 1)
        self.assertEqual(
            live_queue['next_token_label'],
            f"P-{live_queue['next_token']:02d}",
        )

        missing = client.get('/api/doctors/clinic/does-not-exist/')
        self.assertEqual(missing.status_code, 404)

    def test_receptionist_demo_login_returns_front_desk_context(self):
        client = APIClient()
        response = client.post(
            '/api/auth/demo-login/',
            {'email': 'reception.patil@demo.gravix'},
            format='json',
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['role'], 'RECEPTIONIST')
        self.assertEqual(response.data['clinic_slug'], 'patil-orthopedic-clinic')
        self.assertEqual(response.data['clinic_name'], 'Patil Orthopaedic Clinic')

        queue = client.get('/api/consultations/queue/')
        self.assertEqual(queue.status_code, 200)
        self.assertTrue(
            all(slot['doctor_id'] == str(self.patil.id) for slot in queue.data)
        )

    def test_doctor_and_receptionist_can_read_workspace_but_only_doctor_edits(self):
        doctor_client = _client('DOCTOR', 'dr.patil@gravixhealth.demo')
        receptionist_client = _client(
            'RECEPTIONIST',
            'reception.patil@gravixhealth.demo',
        )
        patient_client = _client('PATIENT', 'aarav.kulkarni@gravixhealth.demo')

        doctor_response = doctor_client.get('/api/doctors/me/workspace/')
        self.assertEqual(doctor_response.status_code, 200)
        self.assertEqual(doctor_response.data['slug'], 'patil-orthopedic-clinic')

        receptionist_response = receptionist_client.get('/api/doctors/me/workspace/')
        self.assertEqual(receptionist_response.status_code, 200)
        self.assertEqual(
            receptionist_response.data['slug'],
            'patil-orthopedic-clinic',
        )

        self.assertEqual(
            receptionist_client.patch(
                '/api/doctors/me/workspace/',
                {'tagline': 'Receptionist cannot edit this'},
                format='json',
            ).status_code,
            403,
        )
        self.assertEqual(
            patient_client.get('/api/doctors/me/workspace/').status_code,
            403,
        )

        updated = doctor_client.patch(
            '/api/doctors/me/workspace/',
            {'tagline': 'Evidence-led orthopaedic recovery.'},
            format='json',
        )
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(
            updated.data['tagline'],
            'Evidence-led orthopaedic recovery.',
        )

    def test_receptionist_queue_is_restricted_to_assigned_clinic(self):
        patil_client = _client(
            'RECEPTIONIST',
            'reception.patil@gravixhealth.demo',
        )
        deshpande_client = _client(
            'RECEPTIONIST',
            'reception.deshpande@gravixhealth.demo',
        )

        patil_queue = patil_client.get('/api/consultations/queue/')
        self.assertEqual(patil_queue.status_code, 200)
        self.assertTrue(patil_queue.data)
        self.assertTrue(
            all(slot['doctor_id'] == str(self.patil.id) for slot in patil_queue.data)
        )

        deshpande_queue = deshpande_client.get('/api/consultations/queue/')
        self.assertEqual(deshpande_queue.status_code, 200)
        self.assertEqual(deshpande_queue.data, [])

        foreign_slot = ConsultationSlot.objects.create(
            patient=self.aarav,
            doctor=self.deshpande,
            booking_mode=ConsultationSlot.BookingMode.CLINIC_QR_WALKIN,
            slot_time=timezone.now(),
            payment_status=ConsultationSlot.PaymentStatus.SIMULATED_PAID,
            amount_inr=500,
        )
        forbidden = patil_client.patch(
            f'/api/consultations/{foreign_slot.id}/status/',
            {'status': ConsultationSlot.QueueStatus.IN_CONSULT},
            format='json',
        )
        self.assertEqual(forbidden.status_code, 403)

    def test_receptionist_is_forbidden_from_clinical_records(self):
        client = _client(
            'RECEPTIONIST',
            'reception.patil@gravixhealth.demo',
        )

        self.assertEqual(client.get('/api/reports/').status_code, 403)
        self.assertEqual(
            client.get('/api/consultations/prescriptions/').status_code,
            403,
        )
        self.assertEqual(
            client.post(
                '/api/consultations/prescriptions/issue/',
                {},
                format='json',
            ).status_code,
            403,
        )
