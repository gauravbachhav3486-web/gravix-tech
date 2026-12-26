import io
import shutil
import tempfile

from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import TestCase, override_settings
from PIL import Image
from rest_framework.test import APIClient

from doctors.models import DoctorProfile
from patients.models import PatientProfile

from .models import DigitalPrescription, MedicineCatalog
from .services import verify_rx_integrity


TEST_MEDIA_ROOT = tempfile.mkdtemp(prefix='gravix-padhav2-media-')


def _client(role, email):
    client = APIClient()
    client.credentials(
        HTTP_X_DEMO_ROLE=role,
        HTTP_X_DEMO_USER_EMAIL=email,
    )
    return client


def _png_upload(name='signature.png'):
    buffer = io.BytesIO()
    Image.new('RGB', (24, 24), (20, 45, 78)).save(buffer, format='PNG')
    return SimpleUploadedFile(
        name,
        buffer.getvalue(),
        content_type='image/png',
    )


@override_settings(MEDIA_ROOT=TEST_MEDIA_ROOT, DEBUG=True)
class Padhav2PrescriptionTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command('seed_synthetic_data', stdout=io.StringIO())
        cls.aarav = PatientProfile.objects.get(
            email='aarav.kulkarni@gravixhealth.demo'
        )
        cls.patil = DoctorProfile.objects.get(
            email='dr.patil@gravixhealth.demo'
        )
        cls.kulkarni = DoctorProfile.objects.get(
            email='dr.kulkarni@gravixhealth.demo'
        )
        cls.rx = DigitalPrescription.objects.get(rx_code='GRX-RX-2026-0142')

    def setUp(self):
        cache.clear()

    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(TEST_MEDIA_ROOT, ignore_errors=True)

    def _issue(self, **overrides):
        payload = {
            'patient_id': str(self.aarav.id),
            'medical_system': 'ORTHO',
            'symptoms': ['Knee pain'],
            'medicines': [
                {
                    'medicine': 'Tab. Dolo 650',
                    'generic_salt': 'Paracetamol',
                    'dosage': '1-0-1',
                    'timing': 'After Food',
                    'days': '5',
                }
            ],
        }
        payload.update(overrides)
        return _client('DOCTOR', self.patil.email).post(
            '/api/consultations/prescriptions/issue/',
            payload,
            format='json',
        )

    def test_catalog_is_filtered_by_doctor_system_and_online_x_flag(self):
        allopathy = _client('DOCTOR', self.patil.email)
        response = allopathy.get(
            '/api/consultations/medicines/search/',
            {'q': 'Dolo', 'mode': 'IN_CLINIC'},
        )
        self.assertEqual(response.status_code, 200)
        names = [item['brand_name'] for item in response.data]
        self.assertIn('Dolo 650', names)
        self.assertTrue(all(item['is_registered'] for item in response.data))
        self.assertEqual(response.data[0]['regulatory_authority'], 'CDSCO India')

        online = allopathy.get(
            '/api/consultations/medicines/search/',
            {'q': 'Moxiforce', 'mode': 'ONLINE'},
        )
        self.assertEqual(online.status_code, 200)
        self.assertTrue(online.data[0]['online_blocked'])
        self.assertIn('in-clinic', online.data[0]['warning'].lower())

        homeopathy = _client('DOCTOR', self.kulkarni.email)
        wrong_pathy = homeopathy.get(
            '/api/consultations/medicines/search/',
            {'q': 'Dolo', 'mode': 'IN_CLINIC'},
        )
        self.assertEqual(wrong_pathy.data, [])
        arnica = homeopathy.get(
            '/api/consultations/medicines/search/',
            {'q': 'Arnica', 'mode': 'IN_CLINIC'},
        )
        self.assertIn('Arnica Montana 30C', [item['brand_name'] for item in arnica.data])

    def test_favorite_medicines_are_one_tap_and_doctor_scoped(self):
        medicine = MedicineCatalog.objects.get(
            brand_name='Dolo 650',
            medical_system='ALLOPATHY',
        )
        patil = _client('DOCTOR', self.patil.email)
        response = patil.post(
            '/api/consultations/medicines/favorites/',
            {
                'medicine_id': str(medicine.id),
                'default_frequency': '1-0-1',
                'default_timing': 'After Food',
                'default_duration': '5',
            },
            format='json',
        )
        self.assertEqual(response.status_code, 201)
        listing = patil.get('/api/consultations/medicines/favorites/')
        self.assertEqual(listing.status_code, 200)
        self.assertIn(
            'Dolo 650',
            [item['medicine']['brand_name'] for item in listing.data],
        )

        kulkarni = _client('DOCTOR', self.kulkarni.email)
        isolated = kulkarni.get('/api/consultations/medicines/favorites/')
        self.assertEqual(isolated.data, [])

    def test_void_is_owner_only_reasoned_and_publicly_visible(self):
        public_url = f'/api/consultations/verify-rx/{self.rx.rx_code}/'
        public = APIClient()
        self.assertEqual(public.get(public_url).data['status'], 'VALID')

        non_owner = _client('DOCTOR', self.kulkarni.email).post(
            f'/api/consultations/prescriptions/{self.rx.id}/void/',
            {'void_reason': 'Wrong medicine'},
            format='json',
        )
        self.assertEqual(non_owner.status_code, 403)

        patil = _client('DOCTOR', self.patil.email)
        too_short = patil.post(
            f'/api/consultations/prescriptions/{self.rx.id}/void/',
            {'void_reason': 'x'},
            format='json',
        )
        self.assertEqual(too_short.status_code, 400)

        response = patil.post(
            f'/api/consultations/prescriptions/{self.rx.id}/void/',
            {'void_reason': 'Wrong medicine selected'},
            format='json',
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['prescription']['status'], 'VOIDED')

        self.rx.refresh_from_db()
        self.assertTrue(verify_rx_integrity(self.rx))
        self.assertEqual(public.get(public_url).data['status'], 'VOIDED')
        self.assertFalse(public.get(public_url).data['valid'])

    def test_void_and_reissue_links_superseded_prescription(self):
        patil = _client('DOCTOR', self.patil.email)
        response = patil.post(
            f'/api/consultations/prescriptions/{self.rx.id}/void/',
            {
                'void_reason': 'Dose correction needed',
                'revised_prescription': {
                    'patient_id': str(self.aarav.id),
                    'medical_system': 'ORTHO',
                    'symptoms': ['Knee pain improving'],
                    'medicines': [
                        {
                            'medicine': 'Tab. Dolo 650',
                            'generic_salt': 'Paracetamol',
                            'dosage': '1-0-0',
                            'timing': 'After Food',
                            'days': '3',
                        }
                    ],
                },
            },
            format='json',
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['prescription']['status'], 'VOIDED')
        self.assertEqual(response.data['revised_prescription']['status'], 'SIGNED')
        self.rx.refresh_from_db()
        self.assertEqual(
            str(self.rx.superseded_by_id),
            response.data['revised_prescription']['id'],
        )
        self.assertTrue(
            DigitalPrescription.objects.get(
                pk=response.data['revised_prescription']['id']
            ).is_locked
        )

    def test_signed_prescription_rejects_put_and_patch(self):
        patil = _client('DOCTOR', self.patil.email)
        url = f'/api/consultations/prescriptions/{self.rx.id}/'
        self.assertEqual(patil.put(url, {'clinical_notes': 'edit'}, format='json').status_code, 403)
        self.assertEqual(
            patil.patch(url, {'clinical_notes': 'edit'}, format='json').status_code,
            403,
        )

    def test_pediatric_weight_is_signed_and_workspace_assets_are_protected(self):
        response = self._issue(patient_weight_kg='12.50')
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data['patient_weight_kg'], '12.50')
        rx = DigitalPrescription.objects.get(pk=response.data['id'])
        self.assertTrue(verify_rx_integrity(rx))

        patil = _client('DOCTOR', self.patil.email)
        update = patil.patch(
            '/api/doctors/me/workspace/',
            {
                'print_mode': 'PRE_PRINTED_A4_MARGIN',
                'signature_file': _png_upload(),
            },
            format='multipart',
        )
        self.assertEqual(update.status_code, 200)
        self.assertEqual(update.data['print_mode'], 'PRE_PRINTED_A4_MARGIN')
        self.assertTrue(update.data['signature_available'])

        asset = patil.get('/api/doctors/me/workspace/assets/signature/')
        self.assertEqual(asset.status_code, 200)
        self.assertEqual(asset['Content-Type'], 'image/png')

        patient = _client('PATIENT', self.aarav.email)
        self.assertEqual(
            patient.get('/api/doctors/me/workspace/assets/signature/').status_code,
            403,
        )

        pdf_upload = SimpleUploadedFile(
            'signature.pdf',
            b'%PDF-1.4\n% synthetic',
            content_type='application/pdf',
        )
        rejected = patil.patch(
            '/api/doctors/me/workspace/',
            {'signature_file': pdf_upload},
            format='multipart',
        )
        self.assertEqual(rejected.status_code, 400)

        public_clinic = APIClient().get('/api/doctors/clinic/patil-orthopedic-clinic/')
        self.assertEqual(public_clinic.status_code, 200)
        self.assertNotIn('signature_url', public_clinic.data)
        self.assertNotIn('stamp_url', public_clinic.data)
