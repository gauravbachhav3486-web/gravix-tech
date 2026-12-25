import shutil
import tempfile
from io import StringIO
from urllib.parse import quote_plus

from django.core.cache import cache
from django.core.exceptions import PermissionDenied
from django.core.management import call_command
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from doctors.models import ClinicWorkspace, DoctorProfile
from doctors.services import REQUIRED_VERIFICATION_STATUS
from patients.models import ConsentGrant, PatientProfile
from super_admin.models import AuditLog, GrievanceTicket


TEST_MEDIA_ROOT = tempfile.mkdtemp(prefix='gravix-phase3-media-')


@override_settings(MEDIA_ROOT=TEST_MEDIA_ROOT)
@override_settings(DEBUG=True)
class Phase3SecurityTests(TestCase):
    def setUp(self):
        cache.clear()

    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(TEST_MEDIA_ROOT, ignore_errors=True)
    @classmethod
    def setUpTestData(cls):
        call_command('seed_synthetic_data', stdout=StringIO())
        cls.aarav = PatientProfile.objects.get(email='aarav.kulkarni@gravixhealth.demo')
        cls.meera = PatientProfile.objects.get(email='meera.joshi@gravixhealth.demo')
        cls.patil = DoctorProfile.objects.get(email='dr.patil@gravixhealth.demo')
        cls.kulkarni = DoctorProfile.objects.get(email='dr.kulkarni@gravixhealth.demo')
        cls.deshmukh = DoctorProfile.objects.get(email='dr.deshmukh@gravixhealth.demo')

    def client_for(self, role, email):
        client = APIClient()
        client.credentials(
            HTTP_X_DEMO_ROLE=role,
            HTTP_X_DEMO_USER_EMAIL=email,
        )
        return client

    def test_synthetic_seed_contract(self):
        self.assertEqual(self.patil.verification_status, REQUIRED_VERIFICATION_STATUS)
        self.assertEqual(self.kulkarni.verification_status, REQUIRED_VERIFICATION_STATUS)
        self.assertEqual(self.deshmukh.verification_status, DoctorProfile.VerificationStatus.PENDING)
        self.assertEqual(self.aarav.critical_allergies, 'Penicillin')
        self.assertEqual(self.meera.critical_allergies, 'None')
        self.assertEqual(
            ConsentGrant.objects.filter(is_active=True).count(),
            1,
        )
        self.assertTrue(
            ConsentGrant.objects.filter(
                patient=self.aarav,
                doctor=self.patil,
                is_active=True,
            ).exists()
        )
        self.assertEqual(GrievanceTicket.objects.count(), 2)
        self.assertTrue(
            AuditLog.objects.filter(action_type='SYNTHETIC_DEMO_SEEDED').exists()
        )

    def test_synthetic_seed_has_nationwide_approved_directory_coverage(self):
        approved_clinics = ClinicWorkspace.objects.filter(
            is_active=True,
            doctor__is_active=True,
            doctor__verification_status=REQUIRED_VERIFICATION_STATUS,
        )
        self.assertGreaterEqual(approved_clinics.count(), 10)
        for city in ('Malegaon', 'Nashik', 'Pune', 'Mumbai'):
            self.assertGreaterEqual(
                approved_clinics.filter(city=city).count(),
                3,
            )
        self.assertGreaterEqual(
            approved_clinics.filter(
                city='New Delhi',
                state='Delhi',
            ).count(),
            1,
        )
        self.assertGreaterEqual(
            approved_clinics.filter(
                city='Bengaluru',
                state='Karnataka',
            ).count(),
            1,
        )
        self.assertGreaterEqual(
            approved_clinics.filter(
                city='Ahmedabad',
                state='Gujarat',
            ).count(),
            1,
        )
        self.assertEqual(
            set(
                approved_clinics.values_list(
                    'doctor__medical_system',
                    flat=True,
                )
            ),
            {'ALLOPATHY', 'AYURVEDA', 'DENTISTRY', 'HOMEOPATHY'},
        )
        for clinic in approved_clinics:
            query = quote_plus(
                ', '.join(
                    (clinic.clinic_name, clinic.address, clinic.city, clinic.state)
                )
            )
            self.assertEqual(
                clinic.google_maps_url,
                'https://www.google.com/maps/search/?api=1&query=' + query,
            )

    def test_doctor_without_consent_gets_403_on_timeline(self):
        client = self.client_for('DOCTOR', self.kulkarni.email)
        response = client.get(f'/api/doctors/patients/{self.aarav.id}/timeline/')
        self.assertEqual(response.status_code, 403)

    def test_pending_doctor_with_consent_stays_blocked_until_reviewed(self):
        patient_client = self.client_for('PATIENT', self.aarav.email)
        doctor_client = self.client_for('DOCTOR', self.deshmukh.email)
        admin_client = self.client_for('SUPER_ADMIN', 'admin@gravixhealth.demo')
        timeline_url = f'/api/doctors/patients/{self.aarav.id}/timeline/'

        grant = patient_client.post(
            '/api/patients/consents/grant/',
            {'doctor_id': str(self.deshmukh.id)},
            format='json',
        )
        self.assertEqual(grant.status_code, 201)
        self.assertEqual(doctor_client.get(timeline_url).status_code, 403)

        review = admin_client.patch(
            f'/api/admin/credentialing/{self.deshmukh.id}/review/',
            {'verification_status': REQUIRED_VERIFICATION_STATUS},
            format='json',
        )
        self.assertEqual(review.status_code, 200)
        self.assertEqual(doctor_client.get(timeline_url).status_code, 200)

    def test_inactive_doctor_is_denied_even_with_consent(self):
        self.assertTrue(
            ConsentGrant.objects.filter(
                patient=self.aarav,
                doctor=self.patil,
                is_active=True,
            ).exists()
        )
        DoctorProfile.objects.filter(pk=self.patil.pk).update(is_active=False)

        doctor_client = self.client_for('DOCTOR', self.patil.email)
        response = doctor_client.get(f'/api/doctors/patients/{self.aarav.id}/timeline/')
        self.assertEqual(response.status_code, 403)

    def test_active_consent_allows_timeline_and_revoke_blocks_immediately(self):
        doctor_client = self.client_for('DOCTOR', self.patil.email)
        patient_client = self.client_for('PATIENT', self.aarav.email)
        timeline_url = f'/api/doctors/patients/{self.aarav.id}/timeline/'

        self.assertEqual(doctor_client.get(timeline_url).status_code, 200)

        revoke = patient_client.post(
            f'/api/patients/consents/{self.patil.id}/revoke/',
            {},
            format='json',
        )
        self.assertEqual(revoke.status_code, 200)
        self.assertFalse(
            ConsentGrant.objects.filter(
                patient=self.aarav,
                doctor=self.patil,
                is_active=True,
            ).exists()
        )
        self.assertEqual(doctor_client.get(timeline_url).status_code, 403)

        regrant = patient_client.post(
            '/api/patients/consents/grant/',
            {'doctor_id': str(self.patil.id)},
            format='json',
        )
        self.assertEqual(regrant.status_code, 201)
        self.assertEqual(doctor_client.get(timeline_url).status_code, 200)
        self.assertEqual(
            ConsentGrant.objects.filter(
                patient=self.aarav,
                doctor=self.patil,
                is_active=True,
            ).count(),
            1,
        )

    def test_patient_cannot_access_admin_credentialing(self):
        client = self.client_for('PATIENT', self.aarav.email)
        response = client.get('/api/admin/credentialing/')
        self.assertEqual(response.status_code, 403)

    def test_audit_logs_cannot_be_deleted(self):
        log = AuditLog.objects.first()
        self.assertIsNotNone(log)

        with self.assertRaises(PermissionDenied):
            log.delete()
        with self.assertRaises(PermissionDenied):
            AuditLog.objects.all().delete()

        self.assertTrue(AuditLog.objects.filter(pk=log.pk).exists())

    def test_grievance_lists_are_scoped_by_actor(self):
        patient_client = self.client_for('PATIENT', self.aarav.email)
        doctor_client = self.client_for('DOCTOR', self.patil.email)
        admin_client = self.client_for('SUPER_ADMIN', 'admin@gravixhealth.demo')

        patient_tickets = patient_client.get('/api/grievances/')
        self.assertEqual(patient_tickets.status_code, 200)
        self.assertEqual(len(patient_tickets.data['results']), 1)
        self.assertEqual(patient_tickets.data['results'][0]['patient_id'], str(self.aarav.id))

        doctor_tickets = doctor_client.get('/api/grievances/')
        self.assertEqual(doctor_tickets.status_code, 200)
        self.assertEqual(len(doctor_tickets.data['results']), 1)
        self.assertEqual(doctor_tickets.data['results'][0]['doctor_id'], str(self.patil.id))

        admin_tickets = admin_client.get('/api/grievances/')
        self.assertEqual(admin_tickets.status_code, 200)
        self.assertEqual(len(admin_tickets.data['results']), 2)

    def test_two_way_grievances_and_super_admin_resolution(self):
        patient_client = self.client_for('PATIENT', self.aarav.email)
        doctor_client = self.client_for('DOCTOR', self.patil.email)
        admin_client = self.client_for('SUPER_ADMIN', 'admin@gravixhealth.demo')

        patient_ticket = patient_client.post(
            '/api/grievances/',
            {
                'doctor_id': str(self.kulkarni.id),
                'category': 'UNPROFESSIONAL_BEHAVIOR',
                'description': 'Synthetic patient-to-doctor test ticket.',
            },
            format='json',
        )
        self.assertEqual(patient_ticket.status_code, 201)
        self.assertEqual(
            patient_ticket.data['direction'],
            GrievanceTicket.Direction.PATIENT_TO_DOCTOR,
        )

        doctor_ticket = doctor_client.post(
            '/api/grievances/',
            {
                'patient_id': str(self.meera.id),
                'category': 'REPEATED_SLOT_NO_SHOW',
                'description': 'Synthetic doctor-to-patient test ticket.',
            },
            format='json',
        )
        self.assertEqual(doctor_ticket.status_code, 201)
        self.assertEqual(
            doctor_ticket.data['direction'],
            GrievanceTicket.Direction.DOCTOR_TO_PATIENT,
        )

        resolve = admin_client.patch(
            f"/api/admin/grievances/{patient_ticket.data['id']}/resolve/",
            {
                'status': GrievanceTicket.Status.RESOLVED,
                'admin_note': 'Synthetic admin resolution note.',
            },
            format='json',
        )
        self.assertEqual(resolve.status_code, 200)
        self.assertEqual(resolve.data['status'], GrievanceTicket.Status.RESOLVED)
        self.assertEqual(
            resolve.data['admin_note'],
            'Synthetic admin resolution note.',
        )
        self.assertTrue(
            AuditLog.objects.filter(action_type='GRIEVANCE_RESOLVED').exists()
        )

    def test_health_endpoint_stays_public(self):
        response = APIClient().get('/api/health/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['status'], 'ok')

    def test_cors_preflight_allows_demo_headers(self):
        response = APIClient().options(
            '/api/patients/me/',
            HTTP_ORIGIN='http://localhost:5173',
            HTTP_ACCESS_CONTROL_REQUEST_METHOD='GET',
            HTTP_ACCESS_CONTROL_REQUEST_HEADERS='x-demo-role,x-demo-user-email',
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response['access-control-allow-origin'],
            'http://localhost:5173',
        )
        allowed_headers = response['access-control-allow-headers'].lower()
        self.assertIn('x-demo-role', allowed_headers)
        self.assertIn('x-demo-user-email', allowed_headers)

    def test_dev_header_authentication_fails_when_debug_false(self):
        client = self.client_for('PATIENT', self.aarav.email)
        with self.settings(DEBUG=False):
            response = client.get('/api/patients/me/')
            self.assertEqual(response.status_code, 401)

    def test_list_endpoints_return_pagination_structure(self):
        admin_client = self.client_for('SUPER_ADMIN', 'admin@gravixhealth.demo')
        response = admin_client.get('/api/admin/audit-logs/')
        self.assertEqual(response.status_code, 200)
        self.assertIn('count', response.data)
        self.assertIn('results', response.data)

        grievances = admin_client.get('/api/grievances/')
        self.assertEqual(grievances.status_code, 200)
        self.assertIn('count', grievances.data)
        self.assertIn('results', grievances.data)



