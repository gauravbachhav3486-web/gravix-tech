"""Doctor patient directory and case history endpoint tests."""

from __future__ import annotations

from datetime import timedelta

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from consultations.models import ConsultationSlot, DigitalPrescription
from doctors.models import DoctorProfile
from patients.models import ConsentGrant, PatientProfile
from reports_ai.models import MedicalReport


@override_settings(DEBUG=True)
class DoctorPatientDirectoryTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        now = timezone.now()
        self.doctor = DoctorProfile.objects.create(
            full_name='Dr. R. Patil',
            email='dr.patil@gravixhealth.demo',
            medical_system=DoctorProfile.MedicalSystem.ALLOPATHY,
            specialty='Orthopedics',
            council_reg_no='MCI-DIR-1001',
            verification_status=DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN,
        )
        self.other_doctor = DoctorProfile.objects.create(
            full_name='Dr. S. Kulkarni',
            email='dr.kulkarni@gravixhealth.demo',
            medical_system=DoctorProfile.MedicalSystem.ALLOPATHY,
            specialty='General Medicine',
            council_reg_no='MCI-DIR-1002',
            verification_status=DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN,
        )
        self.consented = PatientProfile.objects.create(
            full_name='Aarav Kulkarni',
            email='aarav.directory@gravixhealth.demo',
            phone='9823011223',
            blood_group='A+',
            critical_allergies='Penicillin',
            age=34,
            gender='M',
        )
        self.walkin = PatientProfile.objects.create(
            full_name='Meera Desai',
            email='meera.directory@gravixhealth.demo',
            phone='9823011224',
            age=29,
            gender='F',
        )
        self.unrelated = PatientProfile.objects.create(
            full_name='Rohan Verma',
            email='rohan.directory@gravixhealth.demo',
            phone='9823011225',
        )
        self.slot = ConsultationSlot.objects.create(
            patient=self.consented,
            doctor=self.doctor,
            slot_time=now - timedelta(days=2),
            consultation_mode=ConsultationSlot.ConsultationMode.IN_CLINIC,
            booking_mode=ConsultationSlot.BookingMode.CLINIC_QR_WALKIN,
            token_number='OPD-14',
        )
        ConsultationSlot.objects.create(
            patient=self.walkin,
            doctor=self.doctor,
            slot_time=now - timedelta(days=1),
            consultation_mode=ConsultationSlot.ConsultationMode.IN_CLINIC,
            booking_mode=ConsultationSlot.BookingMode.CLINIC_QR_WALKIN,
            token_number='OPD-15',
        )
        ConsentGrant.objects.create(patient=self.consented, doctor=self.doctor, is_active=True)
        self.rx = DigitalPrescription.objects.create(
            rx_code='GRX-RX-DIR-01',
            consultation=self.slot,
            patient=self.consented,
            doctor=self.doctor,
            medical_system=DigitalPrescription.MedicalSystem.ALLOPATHY,
            symptoms=['Knee pain'],
            medicines=[
                {
                    'medicine': 'Dolo 650',
                    'dosage': '1-0-1',
                    'days': '5',
                    'timing': 'After Food',
                    'instructions': 'After meals',
                }
            ],
            clinical_notes='Orthopedic follow-up',
            hmac_signature='test-signature',
            issued_at=now - timedelta(days=2),
        )
        self.report = MedicalReport.objects.create(
            patient=self.consented,
            title='CBC Lab Report',
            report_type=MedicalReport.ReportType.LAB_REPORT,
            mime_type='application/pdf',
            ai_summary='Blood counts are within the normal reference range.',
        )

    def _headers(self):
        return {
            'HTTP_X_DEMO_ROLE': 'DOCTOR',
            'HTTP_X_DEMO_USER_EMAIL': 'dr.patil@demo.gravix',
        }

    def test_directory_includes_all_linked_patients_and_supports_search(self):
        response = self.client.get('/api/doctors/my-patients/', **self._headers())
        self.assertEqual(response.status_code, 200)
        names = {item['name'] for item in response.json()['patients']}
        self.assertEqual(names, {'Aarav Kulkarni', 'Meera Desai'})
        self.assertNotIn('Rohan Verma', names)

        by_name = self.client.get('/api/doctors/my-patients/?q=Aarav', **self._headers())
        self.assertEqual([item['name'] for item in by_name.json()['patients']], ['Aarav Kulkarni'])

        by_phone = self.client.get('/api/doctors/my-patients/?q=9823011224', **self._headers())
        self.assertEqual([item['name'] for item in by_phone.json()['patients']], ['Meera Desai'])

    def test_records_include_summary_prescriptions_and_consented_reports(self):
        response = self.client.get(
            f'/api/doctors/my-patients/{self.consented.id}/records/',
            **self._headers(),
        )
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload['patient']['name'], 'Aarav Kulkarni')
        self.assertEqual(payload['patient']['allergies'], 'Penicillin')
        self.assertEqual(payload['patient']['blood_group'], 'A+')
        self.assertEqual(payload['patient']['total_visits'], 1)
        self.assertIsNotNone(payload['patient']['last_visit'])

        self.assertEqual(len(payload['prescriptions']), 1)
        rx = payload['prescriptions'][0]
        self.assertEqual(rx['rx_code'], 'GRX-RX-DIR-01')
        self.assertEqual(rx['diagnosis_notes'], 'Orthopedic follow-up')
        self.assertEqual(rx['medicines'][0]['dosage'], '1-0-1')
        self.assertEqual(rx['medicines'][0]['duration'], '5')
        self.assertEqual(rx['medicines'][0]['instructions'], 'After meals')
        self.assertIn('Dolo 650', rx['dosage'])

        self.assertEqual(len(payload['reports']), 1)
        report = payload['reports'][0]
        self.assertEqual(report['title'], 'CBC Lab Report')
        self.assertEqual(
            report['plain_language_summary'],
            'Blood counts are within the normal reference range.',
        )
        self.assertEqual(report['file_url'], f'/api/reports/{self.report.id}/file/')

    def test_reports_hidden_without_active_consent(self):
        self.walkin.consent_grants.all().delete()
        MedicalReport.objects.create(
            patient=self.walkin,
            title='Private X-Ray',
            report_type=MedicalReport.ReportType.XRAY_IMAGE,
            mime_type='image/png',
            ai_summary='Private summary',
        )
        response = self.client.get(
            f'/api/doctors/my-patients/{self.walkin.id}/records/',
            **self._headers(),
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['reports'], [])

    def test_other_doctor_and_unrelated_patient_are_denied(self):
        other_headers = {
            'HTTP_X_DEMO_ROLE': 'DOCTOR',
            'HTTP_X_DEMO_USER_EMAIL': 'dr.kulkarni@demo.gravix',
        }
        other_directory = self.client.get('/api/doctors/my-patients/', **other_headers)
        self.assertEqual(other_directory.json()['patients'], [])
        other_records = self.client.get(
            f'/api/doctors/my-patients/{self.consented.id}/records/',
            **other_headers,
        )
        self.assertEqual(other_records.status_code, 404)
        unrelated = self.client.get(
            f'/api/doctors/my-patients/{self.unrelated.id}/records/',
            **self._headers(),
        )
        self.assertEqual(unrelated.status_code, 404)
