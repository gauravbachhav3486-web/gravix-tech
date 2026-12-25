import hashlib
import io
import os
import shutil
import tempfile

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from reportlab.pdfgen import canvas
from rest_framework.test import APIClient

from .models import DoctorProfile


def _synthetic_pdf() -> bytes:
    output = io.BytesIO()
    pdf = canvas.Canvas(output)
    pdf.drawString(72, 720, 'Synthetic medical council registration certificate')
    pdf.drawString(72, 700, 'Registration: MMC-STEP33-TEST')
    pdf.save()
    return output.getvalue()


@override_settings(DEBUG=True)
class CertificateVaultTests(TestCase):
    def setUp(self):
        self.media_root = tempfile.mkdtemp(prefix='gravix-cert-tests-')
        self.media_override = override_settings(MEDIA_ROOT=self.media_root)
        self.media_override.enable()
        self.addCleanup(self.media_override.disable)
        self.addCleanup(shutil.rmtree, self.media_root, True)

        self.doctor = DoctorProfile.objects.create(
            full_name='Dr. Vault Test',
            email='doctor.vault@example.test',
            medical_system=DoctorProfile.MedicalSystem.ALLOPATHY,
            specialty='General Physician',
            council_reg_no='MMC-STEP33-TEST',
            verification_status=(
                DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN
            ),
        )

    @staticmethod
    def client_for(role, email):
        client = APIClient()
        client.credentials(
            HTTP_X_DEMO_ROLE=role,
            HTTP_X_DEMO_USER_EMAIL=email,
        )
        return client

    def _upload_certificate(self, *, declared='true', content=None):
        certificate = content or _synthetic_pdf()
        uploaded = SimpleUploadedFile(
            'council-certificate.pdf',
            certificate,
            content_type='application/pdf',
        )
        return self.client_for('DOCTOR', self.doctor.email).post(
            '/api/doctors/me/certificate/upload/',
            {
                'certificate_file': uploaded,
                'anti_quackery_declared': declared,
            },
            format='multipart',
        )

    def test_duplicate_council_registration_is_rejected_case_insensitively(self):
        response = APIClient().post(
            '/api/auth/register/',
            {
                'email': 'duplicate.doctor@example.test',
                'password': 'SecurePassword123',
                'role': 'DOCTOR',
                'full_name': 'Dr. Duplicate',
                'council_reg_no': 'mmc-step33-test',
            },
            format='json',
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.data['detail'],
            'This Medical Council Registration Number is already registered',
        )
        self.assertFalse(
            DoctorProfile.objects.filter(
                email='duplicate.doctor@example.test'
            ).exists()
        )

    def test_upload_requires_declaration_and_watermarks_with_sha256(self):
        missing_declaration = self._upload_certificate(declared='false')
        self.assertEqual(missing_declaration.status_code, 400)

        original = _synthetic_pdf()
        expected_sha = hashlib.sha256(original).hexdigest()
        uploaded = self._upload_certificate(content=original)
        self.assertEqual(uploaded.status_code, 201)
        self.assertEqual(uploaded.data['certificate_sha256'], expected_sha)
        self.assertTrue(uploaded.data['certificate_available'])
        self.assertTrue(uploaded.data['anti_quackery_declared'])

        self.doctor.refresh_from_db()
        self.assertEqual(self.doctor.certificate_sha256, expected_sha)
        self.assertIsNotNone(self.doctor.certificate_uploaded_at)
        self.assertTrue(self.doctor.certificate_file)
        with self.doctor.certificate_file.open('rb') as stored:
            stored_bytes = stored.read()
        self.assertNotEqual(stored_bytes, original)

        import pymupdf

        document = pymupdf.open(stream=stored_bytes, filetype='pdf')
        try:
            text = document[0].get_text()
        finally:
            document.close()
        self.assertIn('VERIFICATION COPY ONLY', text)
        self.assertIn('GRAVIX TECH', text)

        audit = self.client_for('DOCTOR', self.doctor.email).get(
            '/api/doctors/me/credential-audit/'
        )
        self.assertEqual(audit.status_code, 200)
        self.assertEqual(audit.data['certificate_sha256'], expected_sha)
        self.assertTrue(
            any(
                event['action_type'] == 'DOCTOR_CERTIFICATE_UPLOADED'
                for event in audit.data['audit_trail']
            )
        )

    def test_certificate_file_is_super_admin_only(self):
        self.assertEqual(self._upload_certificate().status_code, 201)
        url = f'/api/admin/credentialing/{self.doctor.id}/certificate/'

        patient = self.client_for('PATIENT', 'patient@example.test')
        self.assertEqual(patient.get(url).status_code, 403)
        other_doctor = self.client_for('DOCTOR', 'other.doctor@example.test')
        self.assertEqual(other_doctor.get(url).status_code, 403)

        admin = self.client_for('SUPER_ADMIN', 'admin@gravixhealth.demo')
        response = admin.get(url)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response['Content-Type'], 'application/pdf')

    def test_approved_doctor_purge_retains_status_and_fingerprint(self):
        self.assertEqual(self._upload_certificate().status_code, 201)
        self.doctor.refresh_from_db()
        stored_path = self.doctor.certificate_file.path
        sha256 = self.doctor.certificate_sha256
        self.assertTrue(os.path.exists(stored_path))

        response = self.client_for('DOCTOR', self.doctor.email).delete(
            '/api/doctors/me/certificate/purge/'
        )
        self.assertEqual(response.status_code, 200)
        self.doctor.refresh_from_db()
        self.assertEqual(
            self.doctor.verification_status,
            DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN,
        )
        self.assertEqual(self.doctor.certificate_sha256, sha256)
        self.assertIsNotNone(self.doctor.certificate_purged_at)
        self.assertFalse(self.doctor.certificate_file)
        self.assertFalse(os.path.exists(stored_path))

    def test_admin_credentialing_exposes_official_registry_links(self):
        self.assertEqual(self._upload_certificate().status_code, 201)
        admin = self.client_for('SUPER_ADMIN', 'admin@gravixhealth.demo')
        response = admin.get('/api/admin/credentialing/')
        self.assertEqual(response.status_code, 200)
        rows = response.data['results'] if isinstance(response.data, dict) else response.data
        doctor = next(row for row in rows if row['id'] == str(self.doctor.id))
        labels = [link['name'] for link in doctor['council_registry_links']]
        self.assertTrue(any('NMC' in label for label in labels))
        self.assertTrue(any('Maharashtra' in label for label in labels))
        self.assertTrue(doctor['certificate_available'])
        self.assertEqual(doctor['certificate_mime_type'], 'application/pdf')
