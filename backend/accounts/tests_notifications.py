"""Role-scoped structured notification endpoint tests."""

from __future__ import annotations

from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from accounts.models import Notification, PlatformUser
from accounts.notifications import create_notification
from doctors.models import ClinicStaff, ClinicWorkspace, DoctorProfile
from patients.models import PatientProfile


@override_settings(DEBUG=True)
class NotificationScopeTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.patient = PatientProfile.objects.create(
            full_name='Aarav Kulkarni',
            email='aarav.kulkarni@gravixhealth.demo',
            phone='9823011223',
        )
        self.other_patient = PatientProfile.objects.create(
            full_name='Meera Desai',
            email='meera.desai@gravixhealth.demo',
            phone='9823011224',
        )
        self.doctor = DoctorProfile.objects.create(
            full_name='Dr. R. Patil',
            email='dr.patil@gravixhealth.demo',
            medical_system=DoctorProfile.MedicalSystem.ALLOPATHY,
            specialty='Orthopedics',
            council_reg_no='MCI-1001',
        )
        self.workspace = ClinicWorkspace.objects.create(
            doctor=self.doctor,
            clinic_name='Patil Orthopedic Clinic',
            slug='patil-orthopedic-clinic',
        )
        self.other_workspace = ClinicWorkspace.objects.create(
            doctor=DoctorProfile.objects.create(
                full_name='Dr. S. Kulkarni',
                email='dr.kulkarni@gravixhealth.demo',
                medical_system=DoctorProfile.MedicalSystem.ALLOPATHY,
                specialty='General Medicine',
                council_reg_no='MCI-1002',
            ),
            clinic_name='Kulkarni Clinic',
            slug='kulkarni-clinic',
        )
        staff_user = PlatformUser.objects.create(
            email='reception.patil@gravixhealth.demo',
            role=PlatformUser.Role.RECEPTIONIST,
            password_hash='unused',
        )
        self.staff = ClinicStaff.objects.create(
            user=staff_user,
            clinic_workspace=self.workspace,
            staff_name='Sneha Patil',
        )
        self._seed_notifications()

    def _seed_notifications(self):
        create_notification(
            role='PATIENT',
            event_type='RX_ISSUED',
            recipient_email=self.patient.email,
            recipient_profile_id=self.patient.id,
            params={
                'doctor_name': 'Dr. R. Patil',
                'patient_name': 'Aarav Kulkarni',
                'case_id': 'RX-01',
                'secret': 'must-not-leak',
            },
        )
        create_notification(
            role='PATIENT',
            event_type='EMERGENCY_QR_ACCESSED',
            recipient_email=self.other_patient.email,
            recipient_profile_id=self.other_patient.id,
            params={'reason': 'Other patient access'},
        )
        Notification.objects.create(
            role='PATIENT',
            event_type='GRIEVANCE_UPDATED',
            recipient_email=self.patient.email,
            recipient_profile_id=self.patient.id,
            params={'case_id': 'WRONG-EVENT'},
        )
        create_notification(
            role='DOCTOR',
            event_type='REPORT_UPLOADED',
            recipient_email=self.doctor.email,
            recipient_profile_id=self.doctor.id,
            params={'patient_name': 'Aarav Kulkarni', 'reason': 'CBC'},
        )
        Notification.objects.create(
            role='DOCTOR',
            event_type='GRIEVANCE_UPDATED',
            recipient_email=self.doctor.email,
            recipient_profile_id=self.doctor.id,
            params={'case_id': 'WRONG-EVENT'},
        )
        create_notification(
            role='RECEPTIONIST',
            event_type='TOKEN_ISSUED',
            recipient_email=self.staff.user.email,
            clinic_slug=self.workspace.slug,
            params={'token': 'OPD-14', 'patient_name': 'Aarav Kulkarni'},
        )
        create_notification(
            role='RECEPTIONIST',
            event_type='TOKEN_ISSUED',
            recipient_email='reception.other@gravixhealth.demo',
            clinic_slug=self.other_workspace.slug,
            params={'token': 'OPD-99'},
        )
        create_notification(
            role='SUPER_ADMIN',
            event_type='CERT_PENDING_REVIEW',
            recipient_email='admin@gravixhealth.demo',
            params={'doctor_name': 'Dr. S. Kulkarni', 'case_id': 'CERT-02'},
        )
        Notification.objects.create(
            role='SUPER_ADMIN',
            event_type='RX_ISSUED',
            recipient_email='admin@gravixhealth.demo',
            params={'case_id': 'WRONG-EVENT'},
        )

    def _headers(self, role: str, email: str = '') -> dict[str, str]:
        headers = {'HTTP_X_DEMO_ROLE': role}
        if email:
            headers['HTTP_X_DEMO_USER_EMAIL'] = email
        return headers

    def test_patient_sees_only_own_allowed_events_and_sanitized_params(self):
        response = self.client.get(
            '/api/notifications/',
            **self._headers('PATIENT', 'aarav.kulkarni@demo.gravix'),
        )
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload['role'], 'PATIENT')
        self.assertEqual(payload['unread_count'], 1)
        self.assertEqual(len(payload['notifications']), 1)
        item = payload['notifications'][0]
        self.assertEqual(item['event_type'], 'RX_ISSUED')
        self.assertEqual(item['params']['case_id'], 'RX-01')
        self.assertNotIn('secret', item['params'])
        self.assertEqual(item['target_tab'], 'health')

    def test_doctor_sees_only_doctor_events(self):
        response = self.client.get(
            '/api/notifications/',
            **self._headers('DOCTOR', 'dr.patil@demo.gravix'),
        )
        self.assertEqual(response.status_code, 200)
        items = response.json()['notifications']
        self.assertEqual([item['event_type'] for item in items], ['REPORT_UPLOADED'])
        self.assertEqual(items[0]['target_tab'], 'opd')

    def test_receptionist_sees_only_assigned_clinic_events(self):
        response = self.client.get(
            '/api/notifications/',
            **self._headers('RECEPTIONIST', 'reception.patil@demo.gravix'),
        )
        self.assertEqual(response.status_code, 200)
        items = response.json()['notifications']
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]['params']['token'], 'OPD-14')

    def test_super_admin_sees_only_admin_events(self):
        response = self.client.get('/api/notifications/', **self._headers('SUPER_ADMIN'))
        self.assertEqual(response.status_code, 200)
        items = response.json()['notifications']
        self.assertEqual([item['event_type'] for item in items], ['CERT_PENDING_REVIEW'])
        self.assertEqual(items[0]['target_tab'], 'credentialing')

    def test_mark_all_read_only_updates_scoped_notifications(self):
        response = self.client.post(
            '/api/notifications/read-all/',
            **self._headers('PATIENT', 'aarav.kulkarni@demo.gravix'),
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['unread_count'], 0)
        self.assertTrue(
            Notification.objects.filter(
                role='PATIENT', event_type='RX_ISSUED', recipient_profile_id=self.patient.id
            ).first().is_read
        )
        self.assertFalse(
            Notification.objects.filter(
                role='SUPER_ADMIN', event_type='CERT_PENDING_REVIEW'
            ).first().is_read
        )
