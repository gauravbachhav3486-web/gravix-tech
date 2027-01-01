import io
import shutil
import tempfile

from django.core.exceptions import PermissionDenied
from django.core.management import call_command
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import Notification, PlatformUser
from consultations.models import ConsultationSlot
from patients.models import PatientProfile

from .models import ClinicStaff, ClinicWorkspace, DoctorProfile, StaffInvite


TEST_MEDIA_ROOT = tempfile.mkdtemp(prefix='gravix-step3-media-')


def _client(role, email):
    client = APIClient()
    client.credentials(
        HTTP_X_DEMO_ROLE=role,
        HTTP_X_DEMO_USER_EMAIL=email,
    )
    return client


@override_settings(MEDIA_ROOT=TEST_MEDIA_ROOT, DEBUG=True)
class ClinicStaffStep3Tests(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command('seed_synthetic_data', stdout=io.StringIO())
        cls.aarav = PatientProfile.objects.get(
            email='aarav.kulkarni@gravixhealth.demo'
        )
        cls.patil = DoctorProfile.objects.get(
            email='dr.patil@gravixhealth.demo'
        )
        cls.patil_clinic = ClinicWorkspace.objects.get(doctor=cls.patil)
        cls.seeded_staff = ClinicStaff.objects.get(
            user__email='reception.patil@gravixhealth.demo'
        )

    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(TEST_MEDIA_ROOT, ignore_errors=True)

    def test_invite_join_revoke_and_desk_takeover_flow(self):
        doctor = _client('DOCTOR', 'dr.patil@gravixhealth.demo')
        initial = doctor.get('/api/doctors/me/workspace/')
        self.assertEqual(initial.status_code, 200)
        self.assertGreaterEqual(initial.data['active_staff_count'], 1)
        self.assertFalse(initial.data['desk_takeover_by_doctor'])
        self.assertEqual(initial.data['clinic_closing_time'], '21:00')

        invite_response = doctor.post(
            '/api/doctors/staff/invite/',
            {
                'staff_name': 'Asha Kadam',
                'staff_phone': '+91 98123 45678',
                'clinic_closing_time': '20:30',
            },
            format='json',
        )
        self.assertEqual(invite_response.status_code, 201)
        code = invite_response.data['invite_code']
        self.assertRegex(code, r'^GRX-\d{4}$')
        self.assertEqual(invite_response.data['staff_phone'], '9812345678')
        self.assertEqual(
            invite_response.data['join_path'],
            f'/login?role=RECEPTIONIST&code={code}',
        )
        self.assertEqual(
            invite_response.data['join_url'],
            f'http://localhost:5173/login?role=RECEPTIONIST&code={code}',
        )
        self.assertEqual(
            invite_response.data['clinic_closing_time'],
            '20:30',
        )
        self.assertEqual(
            invite_response.data['clinic_closing_time_display'],
            '8:30 PM',
        )

        workspace_after_invite = doctor.get('/api/doctors/me/workspace/')
        self.assertEqual(
            workspace_after_invite.data['clinic_closing_time'],
            '20:30',
        )
        self.assertTrue(
            StaffInvite.objects.filter(
                invite_code=code,
                staff_phone='9812345678',
                is_active=True,
            ).exists()
        )

        receptionist_client = APIClient()
        wrong_code = receptionist_client.post(
            '/api/doctors/staff/join/',
            {
                'invite_code': 'GRX-0000',
                'phone': '9812345678',
                'password': 'FrontDesk@123',
            },
            format='json',
        )
        self.assertEqual(wrong_code.status_code, 400)

        joined = receptionist_client.post(
            '/api/doctors/staff/join/',
            {
                'invite_code': code,
                'phone': '+91 98123 45678',
                'password': 'FrontDesk@123',
            },
            format='json',
        )
        self.assertEqual(joined.status_code, 201)
        self.assertEqual(joined.data['role'], 'RECEPTIONIST')
        self.assertEqual(joined.data['staff_name'], 'Asha Kadam')
        self.assertEqual(
            joined.data['clinic_slug'],
            'patil-orthopedic-clinic',
        )
        self.assertIn('grx_access_token', receptionist_client.cookies)

        rejoined = APIClient().post(
            '/api/doctors/staff/join/',
            {
                'invite_code': code.lower(),
                'phone': '9812345678',
                'password': 'FrontDesk@123',
            },
            format='json',
        )
        self.assertEqual(rejoined.status_code, 200)
        self.assertEqual(rejoined.data['staff_name'], 'Asha Kadam')

        wrong_password = APIClient().post(
            '/api/doctors/staff/join/',
            {
                'invite_code': code,
                'phone': '9812345678',
                'password': 'wrong-password',
            },
            format='json',
        )
        self.assertEqual(wrong_password.status_code, 400)

        new_staff = ClinicStaff.objects.select_related('user').get(
            staff_phone='9812345678'
        )
        self.assertTrue(new_staff.is_active)
        self.assertEqual(new_staff.user.role, PlatformUser.Role.RECEPTIONIST)
        self.assertEqual(new_staff.invite_code, code)
        staff_queue = receptionist_client.get('/api/consultations/queue/')
        self.assertEqual(staff_queue.status_code, 200)
        self.assertTrue(
            all(
                slot['doctor_id'] == str(self.patil.id)
                for slot in staff_queue.data
            )
        )

        workspace_after_join = doctor.get('/api/doctors/me/workspace/')
        self.assertEqual(workspace_after_join.data['active_staff_count'], 2)
        joined_payload = next(
            member
            for member in workspace_after_join.data['staff']
            if member['id'] == new_staff.id
        )
        self.assertEqual(joined_payload['staff_phone'], '9812345678')
        self.assertEqual(joined_payload['clinic_closing_time'], '20:30')

        takeover = doctor.post('/api/doctors/desk-takeover/', {}, format='json')
        self.assertEqual(takeover.status_code, 200)
        self.assertTrue(takeover.data['desk_takeover_by_doctor'])
        workspace_taken_over = doctor.get('/api/doctors/me/workspace/')
        self.assertTrue(workspace_taken_over.data['desk_takeover_by_doctor'])
        hand_back = doctor.post(
            '/api/doctors/desk-takeover/',
            {'desk_takeover_by_doctor': False},
            format='json',
        )
        self.assertEqual(hand_back.status_code, 200)
        self.assertFalse(hand_back.data['desk_takeover_by_doctor'])

        self.assertEqual(
            receptionist_client.post(
                '/api/doctors/staff/invite/',
                {
                    'staff_name': 'Not Allowed',
                    'staff_phone': '9812345679',
                },
                format='json',
            ).status_code,
            403,
        )

        revoked = doctor.post(
            f'/api/doctors/staff/{new_staff.id}/revoke/',
            {},
            format='json',
        )
        self.assertEqual(revoked.status_code, 200)
        self.assertFalse(revoked.data['is_active'])
        self.assertEqual(revoked.data['active_staff_count'], 1)
        new_staff.refresh_from_db()
        new_staff.user.refresh_from_db()
        self.assertFalse(new_staff.is_active)
        self.assertFalse(new_staff.user.is_active)
        self.assertFalse(
            StaffInvite.objects.get(invite_code=code).is_active
        )
        self.assertFalse(
            receptionist_client.get('/api/consultations/queue/').status_code
            == 200
        )

    def test_payment_audit_is_immutable_and_closing_summary_sends_notification(self):
        receptionist = _client(
            'RECEPTIONIST',
            'reception.patil@gravixhealth.demo',
        )
        doctor = _client('DOCTOR', 'dr.patil@gravixhealth.demo')
        today = timezone.localdate()

        cash_slot = ConsultationSlot.objects.create(
            patient=self.aarav,
            doctor=self.patil,
            booking_mode=ConsultationSlot.BookingMode.CLINIC_QR_WALKIN,
            slot_time=timezone.now(),
            payment_status=ConsultationSlot.PaymentStatus.PENDING,
            payment_mode=ConsultationSlot.PaymentMode.CASH,
            fee_amount=400,
            amount_inr=400,
        )
        upi_slot = ConsultationSlot.objects.create(
            patient=self.aarav,
            doctor=self.patil,
            booking_mode=ConsultationSlot.BookingMode.CLINIC_QR_WALKIN,
            slot_time=timezone.now(),
            payment_status=ConsultationSlot.PaymentStatus.PENDING,
            payment_mode=ConsultationSlot.PaymentMode.UPI,
            fee_amount=300,
            amount_inr=300,
        )
        unpaid_slot = ConsultationSlot.objects.create(
            patient=self.aarav,
            doctor=self.patil,
            booking_mode=ConsultationSlot.BookingMode.CLINIC_QR_WALKIN,
            slot_time=timezone.now(),
            payment_status=ConsultationSlot.PaymentStatus.PENDING,
            payment_mode=ConsultationSlot.PaymentMode.CASH,
            fee_amount=200,
            amount_inr=200,
        )

        cash_confirmed = receptionist.post(
            f'/api/consultations/{cash_slot.id}/confirm-payment/',
            {'payment_mode': 'CASH'},
            format='json',
        )
        self.assertEqual(cash_confirmed.status_code, 200)
        self.assertEqual(cash_confirmed.data['collected_by'], 'Sneha Patil')
        self.assertIsNotNone(cash_confirmed.data['paid_at'])

        upi_slot.utr_number = '888877776666'
        upi_slot.payment_mode = ConsultationSlot.PaymentMode.UPI
        upi_slot.save(update_fields=['utr_number', 'payment_mode'])
        upi_confirmed = receptionist.post(
            f'/api/consultations/{upi_slot.id}/confirm-payment/',
            {'payment_mode': 'UPI'},
            format='json',
        )
        self.assertEqual(upi_confirmed.status_code, 200)
        self.assertEqual(upi_confirmed.data['collected_by'], 'Sneha Patil')
        self.assertIsNotNone(upi_confirmed.data['paid_at'])

        cash_slot.refresh_from_db()
        upi_slot.refresh_from_db()
        self.assertEqual(cash_slot.payment_status, 'PAID')
        self.assertIsNotNone(cash_slot.paid_at)
        with self.assertRaises(PermissionDenied):
            cash_slot.delete()
        with self.assertRaises(PermissionDenied):
            ConsultationSlot.objects.filter(pk=upi_slot.pk).delete()
        self.assertTrue(
            ConsultationSlot.objects.filter(pk=cash_slot.pk).exists()
        )
        unpaid_slot.delete()
        self.assertFalse(
            ConsultationSlot.objects.filter(pk=unpaid_slot.pk).exists()
        )

        summary = receptionist.get('/api/doctors/daily-closing-summary/')
        self.assertEqual(summary.status_code, 200)
        self.assertEqual(summary.data['clinic_name'], self.patil_clinic.clinic_name)
        self.assertEqual(summary.data['date'], today.isoformat())
        expected_total = ConsultationSlot.objects.filter(
            doctor=self.patil,
            slot_time__date=today,
        ).count()
        expected_completed = ConsultationSlot.objects.filter(
            doctor=self.patil,
            slot_time__date=today,
            queue_status=ConsultationSlot.QueueStatus.COMPLETED,
        ).count()
        self.assertEqual(summary.data['total_opd'], expected_total)
        self.assertEqual(summary.data['completed_count'], expected_completed)
        self.assertGreaterEqual(summary.data['cash_collected_total'], 400)
        self.assertGreaterEqual(summary.data['online_upi_total'], 300)
        self.assertEqual(
            summary.data['grand_total'],
            summary.data['cash_collected_total']
            + summary.data['online_upi_total'],
        )
        self.assertIn('Sneha Patil', summary.data['collected_by_staff_name'])
        self.assertIn(self.patil_clinic.clinic_name, summary.data['summary_text'])
        self.assertIn('400', summary.data['summary_text'])
        self.assertTrue(
            summary.data['whatsapp_url'].startswith('https://wa.me/91')
        )
        self.assertTrue(summary.data['sms_url'].startswith('sms:+91'))

        sent = receptionist.post(
            '/api/doctors/daily-closing-summary/',
            {},
            format='json',
        )
        self.assertEqual(sent.status_code, 200)
        self.assertTrue(sent.data['notification_sent'])
        self.assertIn('whatsapp_url', sent.data)
        notification = Notification.objects.get(
            pk=sent.data['notification_id']
        )
        self.assertEqual(notification.role, 'DOCTOR')
        self.assertEqual(notification.event_type, 'DAILY_CLOSING_SUMMARY')
        self.assertEqual(
            notification.recipient_profile_id,
            self.patil.id,
        )
        self.assertEqual(notification.clinic_slug, self.patil_clinic.slug)

        doctor_summary = doctor.get('/api/doctors/daily-closing-summary/')
        self.assertEqual(doctor_summary.status_code, 200)
        self.assertFalse(
            _client('PATIENT', 'aarav.kulkarni@gravixhealth.demo')
            .get('/api/doctors/daily-closing-summary/')
            .status_code
            == 200
        )

        revoked = doctor.post(
            f'/api/doctors/staff/{self.seeded_staff.id}/revoke/',
            {},
            format='json',
        )
        self.assertEqual(revoked.status_code, 200)
        cash_slot.refresh_from_db()
        upi_slot.refresh_from_db()
        self.assertEqual(cash_slot.collected_by, 'Sneha Patil')
        self.assertEqual(upi_slot.collected_by, 'Sneha Patil')
        self.assertTrue(
            ConsultationSlot.objects.filter(pk=cash_slot.pk).exists()
        )
        self.assertIsNotNone(cash_slot.paid_at)
        self.assertEqual(receptionist.get('/api/consultations/queue/').status_code, 403)

    def test_takeover_pauses_receptionist_payments_refunds_and_closing_time_syncs_staff(self):
        doctor = _client('DOCTOR', 'dr.patil@gravixhealth.demo')
        receptionist = _client(
            'RECEPTIONIST',
            'reception.patil@gravixhealth.demo',
        )

        closing_update = doctor.patch(
            '/api/doctors/me/workspace/',
            {'clinic_closing_time': '19:45'},
            format='json',
        )
        self.assertEqual(closing_update.status_code, 200)
        self.assertEqual(closing_update.data['clinic_closing_time'], '19:45')
        self.patil_clinic.refresh_from_db()
        self.assertEqual(
            self.patil_clinic.clinic_closing_time.strftime('%H:%M'),
            '19:45',
        )
        active_staff = ClinicStaff.objects.filter(
            clinic_workspace=self.patil_clinic,
            is_active=True,
        )
        self.assertTrue(active_staff.exists())
        self.assertTrue(
            all(
                staff.clinic_closing_time.strftime('%H:%M') == '19:45'
                for staff in active_staff
            )
        )

        pending_slot = ConsultationSlot.objects.create(
            patient=self.aarav,
            doctor=self.patil,
            booking_mode=ConsultationSlot.BookingMode.CLINIC_QR_WALKIN,
            slot_time=timezone.now(),
            payment_status=ConsultationSlot.PaymentStatus.PENDING,
            payment_mode=ConsultationSlot.PaymentMode.CASH,
            fee_amount=350,
            amount_inr=350,
        )
        refund_slot = ConsultationSlot.objects.create(
            patient=self.aarav,
            doctor=self.patil,
            booking_mode=ConsultationSlot.BookingMode.CLINIC_QR_WALKIN,
            slot_time=timezone.now(),
            payment_status=ConsultationSlot.PaymentStatus.PAID,
            payment_mode=ConsultationSlot.PaymentMode.UPI,
            utr_number='123456789012',
            fee_amount=300,
            amount_inr=300,
            refund_status=ConsultationSlot.RefundStatus.REQUESTED,
            refund_reason='Patient requested refund before consult',
            patient_refund_upi='aarav@upi',
            refund_requested_at=timezone.now(),
        )

        takeover = doctor.post(
            '/api/doctors/desk-takeover/',
            {'desk_takeover_by_doctor': True},
            format='json',
        )
        self.assertEqual(takeover.status_code, 200)
        self.assertTrue(takeover.data['desk_takeover_by_doctor'])

        blocked_payment = receptionist.post(
            f'/api/consultations/{pending_slot.id}/confirm-payment/',
            {'payment_mode': 'CASH'},
            format='json',
        )
        self.assertEqual(blocked_payment.status_code, 403)
        self.assertEqual(
            blocked_payment.data['detail'],
            'The doctor has temporarily taken over the front desk. '
            'Payment collection is paused.',
        )
        pending_slot.refresh_from_db()
        self.assertEqual(
            pending_slot.payment_status,
            ConsultationSlot.PaymentStatus.PENDING,
        )

        blocked_refund = receptionist.post(
            f'/api/consultations/{refund_slot.id}/settle-refund/',
            {'refund_utr': '123456789013'},
            format='json',
        )
        self.assertEqual(blocked_refund.status_code, 403)
        self.assertEqual(
            blocked_refund.data['detail'],
            'The doctor has temporarily taken over the front desk. '
            'Refund settlement is paused.',
        )
        refund_slot.refresh_from_db()
        self.assertEqual(
            refund_slot.refund_status,
            ConsultationSlot.RefundStatus.REQUESTED,
        )

        hand_back = doctor.post(
            '/api/doctors/desk-takeover/',
            {'desk_takeover_by_doctor': False},
            format='json',
        )
        self.assertEqual(hand_back.status_code, 200)
        self.assertFalse(hand_back.data['desk_takeover_by_doctor'])

        allowed_payment = receptionist.post(
            f'/api/consultations/{pending_slot.id}/confirm-payment/',
            {'payment_mode': 'CASH'},
            format='json',
        )
        self.assertEqual(allowed_payment.status_code, 200)
        allowed_refund = receptionist.post(
            f'/api/consultations/{refund_slot.id}/settle-refund/',
            {'refund_utr': '123456789013'},
            format='json',
        )
        self.assertEqual(allowed_refund.status_code, 200)
