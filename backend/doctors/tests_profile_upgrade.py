import io
import shutil
import tempfile

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from reportlab.pdfgen import canvas
from rest_framework.test import APIClient

from .models import DoctorProfile
from .serializers import VERIFIED_CREDENTIAL_LOCK_MESSAGE


def _synthetic_pdf(label='Synthetic qualification certificate') -> bytes:
    output = io.BytesIO()
    pdf = canvas.Canvas(output)
    pdf.drawString(72, 720, label)
    pdf.save()
    return output.getvalue()


@override_settings(DEBUG=True)
class DoctorProfileUpgradeTests(TestCase):
    def setUp(self):
        self.media_root = tempfile.mkdtemp(prefix='gravix-profile-tests-')
        self.media_override = override_settings(MEDIA_ROOT=self.media_root)
        self.media_override.enable()
        self.addCleanup(self.media_override.disable)
        self.addCleanup(shutil.rmtree, self.media_root, True)

        self.verified = DoctorProfile.objects.create(
            full_name='Dr. Verified Profile',
            email='verified.profile@example.test',
            medical_system=DoctorProfile.MedicalSystem.ALLOPATHY,
            specialty='Orthopaedics',
            qualification='MS Ortho',
            council_reg_no='MMC-PROFILE-0001',
            verification_status=(
                DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN
            ),
        )
        self.pending = DoctorProfile.objects.create(
            full_name='Dr. Pending Profile',
            email='pending.profile@example.test',
            medical_system=DoctorProfile.MedicalSystem.ALLOPATHY,
            specialty='General Physician',
            qualification='MBBS',
            council_reg_no='MMC-PROFILE-0002',
            verification_status=DoctorProfile.VerificationStatus.PENDING,
        )

    @staticmethod
    def client_for(role, email):
        client = APIClient()
        client.credentials(
            HTTP_X_DEMO_ROLE=role,
            HTTP_X_DEMO_USER_EMAIL=email,
        )
        return client

    def _submit_upgrade(self, client, *, qualification='MD Orthopaedics',
                        reg='MMC-PROFILE-9001'):
        certificate = SimpleUploadedFile(
            'qualification-certificate.pdf',
            _synthetic_pdf(),
            content_type='application/pdf',
        )
        return client.post(
            '/api/doctors/me/qualification-upgrade/',
            {
                'new_qualification': qualification,
                'new_council_reg': reg,
                'certificate_file': certificate,
            },
            format='multipart',
        )

    def test_profile_get_exposes_verified_degree_and_live_status(self):
        response = self.client_for('DOCTOR', self.verified.email).get(
            '/api/doctors/me/profile/'
        )
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data['is_verified'])
        self.assertEqual(response.data['qualification'], 'MS Ortho')
        self.assertEqual(response.data['council_reg_no'], 'MMC-PROFILE-0001')
        self.assertEqual(response.data['council_reg_number'], 'MMC-PROFILE-0001')
        self.assertEqual(response.data['live_opd_status'], 'AVAILABLE')

    def test_verified_doctor_can_instantly_update_live_opd_status(self):
        client = self.client_for('DOCTOR', self.verified.email)
        response = client.patch(
            '/api/doctors/me/profile/',
            {'live_opd_status': 'IN_CONSULT'},
            format='json',
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['live_opd_status'], 'IN_CONSULT')
        self.verified.refresh_from_db()
        self.assertEqual(self.verified.live_opd_status, 'IN_CONSULT')
        self.assertEqual(self.verified.qualification, 'MS Ortho')

    def test_verified_doctor_cannot_directly_edit_qualification_or_council_reg(self):
        client = self.client_for('DOCTOR', self.verified.email)
        for payload in (
            {'qualification': 'MD Cardio'},
            {'council_reg_no': 'MMC-HACKED-0001'},
            {'council_reg_number': 'MMC-HACKED-0002'},
        ):
            response = client.patch(
                '/api/doctors/me/profile/',
                payload,
                format='json',
            )
            self.assertEqual(response.status_code, 403)
            self.assertEqual(
                response.data['detail'],
                VERIFIED_CREDENTIAL_LOCK_MESSAGE,
            )
        self.verified.refresh_from_db()
        self.assertEqual(self.verified.qualification, 'MS Ortho')
        self.assertEqual(self.verified.council_reg_no, 'MMC-PROFILE-0001')

    def test_pending_doctor_can_edit_qualification_directly(self):
        client = self.client_for('DOCTOR', self.pending.email)
        response = client.patch(
            '/api/doctors/me/profile/',
            {'qualification': 'MBBS, MD'},
            format='json',
        )
        self.assertEqual(response.status_code, 200)
        self.pending.refresh_from_db()
        self.assertEqual(self.pending.qualification, 'MBBS, MD')

    def test_verified_doctor_submits_qualification_upgrade_and_admin_approves(self):
        doctor_client = self.client_for('DOCTOR', self.verified.email)
        response = self._submit_upgrade(doctor_client)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.data['pending_qualification'],
            'MD Orthopaedics',
        )
        self.assertEqual(
            response.data['pending_council_reg_number'],
            'MMC-PROFILE-9001',
        )
        self.verified.refresh_from_db()
        self.assertEqual(self.verified.verification_status,
                         DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN)
        self.assertTrue(self.verified.is_verified)
        self.assertEqual(self.verified.qualification, 'MS Ortho')
        self.assertTrue(self.verified.pending_qualification_doc)

        admin_client = self.client_for('SUPER_ADMIN', 'super.admin@gravixhealth.demo')
        queue = admin_client.get('/api/admin/credentialing/')
        self.assertEqual(queue.status_code, 200)
        self.assertTrue(
            any(
                item['id'] == str(self.verified.id)
                and item['pending_qualification'] == 'MD Orthopaedics'
                and item['pending_qualification_doc_url']
                for item in queue.data
            )
        )

        doc_url = f'/api/admin/credentialing/{self.verified.id}/qualification-doc/'
        self.assertEqual(admin_client.get(doc_url).status_code, 200)
        self.assertEqual(doctor_client.get(doc_url).status_code, 403)

        review = admin_client.patch(
            f'/api/admin/credentialing/{self.verified.id}/review/',
            {'upgrade_action': 'APPROVE'},
            format='json',
        )
        self.assertEqual(review.status_code, 200)
        self.verified.refresh_from_db()
        self.assertEqual(self.verified.qualification, 'MD Orthopaedics')
        self.assertEqual(self.verified.council_reg_no, 'MMC-PROFILE-9001')
        self.assertEqual(self.verified.verification_status,
                         DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN)
        self.assertTrue(self.verified.is_verified)
        self.assertEqual(self.verified.pending_qualification, '')
        self.assertEqual(self.verified.pending_council_reg_number, '')
        self.assertFalse(self.verified.pending_qualification_doc)

    def test_admin_rejecting_upgrade_retains_verified_credentials(self):
        doctor_client = self.client_for('DOCTOR', self.verified.email)
        self.assertEqual(self._submit_upgrade(doctor_client).status_code, 200)
        admin_client = self.client_for('SUPER_ADMIN', 'super.admin@gravixhealth.demo')
        review = admin_client.patch(
            f'/api/admin/credentialing/{self.verified.id}/review/',
            {'upgrade_action': 'REJECT'},
            format='json',
        )
        self.assertEqual(review.status_code, 200)
        self.verified.refresh_from_db()
        self.assertEqual(self.verified.qualification, 'MS Ortho')
        self.assertEqual(self.verified.council_reg_no, 'MMC-PROFILE-0001')
        self.assertEqual(self.verified.verification_status,
                         DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN)
        self.assertTrue(self.verified.is_verified)
        self.assertEqual(self.verified.pending_qualification, '')
        self.assertEqual(self.verified.pending_council_reg_number, '')
        self.assertFalse(self.verified.pending_qualification_doc)

    def test_admin_can_still_approve_pending_doctor_without_upgrade(self):
        admin_client = self.client_for('SUPER_ADMIN', 'super.admin@gravixhealth.demo')
        review = admin_client.patch(
            f'/api/admin/credentialing/{self.pending.id}/review/',
            {'verification_status': 'DOCUMENTS_REVIEWED_BY_ADMIN'},
            format='json',
        )
        self.assertEqual(review.status_code, 200)
        self.pending.refresh_from_db()
        self.assertEqual(self.pending.verification_status,
                         DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN)
        self.assertTrue(self.pending.is_verified)
