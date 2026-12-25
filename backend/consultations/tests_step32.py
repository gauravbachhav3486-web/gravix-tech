import io
from datetime import timedelta

from django.core.management import call_command
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from doctors.models import DoctorProfile
from patients.models import PatientProfile
from super_admin.models import AuditLog

from .models import ConsultationSlot


@override_settings(DEBUG=True)
class RefundLifecycleTests(TestCase):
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
        cls.paid_slot = ConsultationSlot.objects.get(
            patient=cls.aarav,
            doctor=cls.patil,
            booking_mode=ConsultationSlot.BookingMode.SCHEDULED_AUDIO,
        )

    @staticmethod
    def client_for(role, email):
        client = APIClient()
        client.credentials(
            HTTP_X_DEMO_ROLE=role,
            HTTP_X_DEMO_USER_EMAIL=email,
        )
        return client

    def _request_refund(self, slot=None, patient=None, **overrides):
        slot = slot or self.paid_slot
        patient = patient or self.aarav
        payload = {
            'refund_reason': 'Doctor unavailable for the visit',
            'patient_refund_upi': 'aarav.refunds@okhdfcbank',
        }
        payload.update(overrides)
        return self.client_for('PATIENT', patient.email).post(
            f'/api/consultations/{slot.id}/request-refund/',
            payload,
            format='json',
        )

    def test_patient_requests_and_clinic_settles_refund(self):
        requested = self._request_refund()
        self.assertEqual(requested.status_code, 200)
        self.assertEqual(requested.data['refund_status'], 'REQUESTED')
        self.assertEqual(
            requested.data['refund_reason'],
            'Doctor unavailable for the visit',
        )
        self.assertEqual(
            requested.data['patient_refund_upi'],
            'aarav.refunds@okhdfcbank',
        )
        self.assertIsNotNone(requested.data['refund_requested_at'])
        self.assertTrue(requested.data['refund_elapsed_hours'] >= 0)

        self.assertTrue(
            AuditLog.objects.filter(
                action_type='REFUND_REQUESTED',
                target_resource_type='ConsultationSlot',
            ).exists()
        )

        foreign = self.client_for(
            'RECEPTIONIST', 'reception.deshpande@gravixhealth.demo'
        ).post(
            f'/api/consultations/{self.paid_slot.id}/settle-refund/',
            {'refund_utr': '777788889999'},
            format='json',
        )
        self.assertEqual(foreign.status_code, 403)

        original_utr = self.client_for(
            'RECEPTIONIST', 'reception.patil@gravixhealth.demo'
        ).post(
            f'/api/consultations/{self.paid_slot.id}/settle-refund/',
            {'refund_utr': self.paid_slot.utr_number},
            format='json',
        )
        self.assertEqual(original_utr.status_code, 400)

        settled = self.client_for(
            'RECEPTIONIST', 'reception.patil@gravixhealth.demo'
        ).post(
            f'/api/consultations/{self.paid_slot.id}/settle-refund/',
            {'refund_utr': '777788889999'},
            format='json',
        )
        self.assertEqual(settled.status_code, 200)
        self.assertEqual(settled.data['refund_status'], 'REFUNDED')
        self.assertEqual(settled.data['refund_utr'], '777788889999')
        self.assertIsNotNone(settled.data['refund_settled_at'])
        self.assertEqual(
            settled.data['payment_status'],
            ConsultationSlot.PaymentStatus.PAID,
        )
        self.assertTrue(
            AuditLog.objects.filter(
                action_type='REFUND_SETTLED',
                target_resource_type='ConsultationSlot',
            ).exists()
        )

        ledger = self.client_for(
            'RECEPTIONIST', 'reception.patil@gravixhealth.demo'
        ).get('/api/consultations/daily-ledger/')
        self.assertEqual(ledger.status_code, 200)
        self.assertEqual(ledger.data['refunded_amount'], 500)
        self.assertEqual(
            ledger.data['net_collection'],
            ledger.data['cash_collected']
            + ledger.data['upi_collected']
            - 500,
        )

    def test_completed_consultation_and_foreign_patient_cannot_request_refund(self):
        self.paid_slot.queue_status = ConsultationSlot.QueueStatus.COMPLETED
        self.paid_slot.save(update_fields=['queue_status'])
        completed = self._request_refund()
        self.assertEqual(completed.status_code, 400)

        self.paid_slot.queue_status = ConsultationSlot.QueueStatus.WAITING
        self.paid_slot.save(update_fields=['queue_status'])
        foreign = self._request_refund(patient=self.meera)
        self.assertEqual(foreign.status_code, 403)

    def test_stale_refund_is_escalated_and_super_admin_can_resolve(self):
        self.paid_slot.refund_status = ConsultationSlot.RefundStatus.REQUESTED
        self.paid_slot.refund_reason = 'Refund not settled by clinic'
        self.paid_slot.patient_refund_upi = 'aarav.refunds@okhdfcbank'
        self.paid_slot.refund_requested_at = timezone.now() - timedelta(hours=49)
        self.paid_slot.save(
            update_fields=[
                'refund_status',
                'refund_reason',
                'patient_refund_upi',
                'refund_requested_at',
            ]
        )

        admin = self.client_for('SUPER_ADMIN', 'admin@demo.gravix')
        escalations = admin.get('/api/super-admin/refund-escalations/')
        self.assertEqual(escalations.status_code, 200)
        record = next(
            item for item in escalations.data if item['id'] == str(self.paid_slot.id)
        )
        self.assertEqual(record['refund_status'], 'ESCALATED')
        self.assertGreaterEqual(record['refund_elapsed_hours'], 48)
        self.paid_slot.refresh_from_db()
        self.assertEqual(
            self.paid_slot.refund_status,
            ConsultationSlot.RefundStatus.ESCALATED,
        )
        self.assertTrue(
            AuditLog.objects.filter(
                action_type='REFUND_ESCALATED',
                actor_role='SYSTEM',
            ).exists()
        )

        resolved = admin.post(
            f'/api/super-admin/refund-escalations/{self.paid_slot.id}/resolve/',
            {
                'action': 'REFUNDED',
                'refund_utr': '987654321098',
                'admin_note': 'Clinic did not respond within 48 hours.',
            },
            format='json',
        )
        self.assertEqual(resolved.status_code, 200)
        self.assertEqual(resolved.data['refund_status'], 'REFUNDED')
        self.assertEqual(resolved.data['refund_utr'], '987654321098')
        self.assertTrue(
            AuditLog.objects.filter(
                action_type='REFUND_RESOLVED',
                actor_role='SUPER_ADMIN',
            ).exists()
        )

    def test_refund_upi_validation_and_duplicate_request_are_blocked(self):
        invalid = self._request_refund(patient_refund_upi='not-a-upi')
        self.assertEqual(invalid.status_code, 400)

        first = self._request_refund()
        self.assertEqual(first.status_code, 200)
        duplicate = self._request_refund()
        self.assertEqual(duplicate.status_code, 400)

    def test_refund_utr_cannot_be_reused_across_refunds(self):
        first = self._request_refund()
        self.assertEqual(first.status_code, 200)
        settled = self.client_for(
            'RECEPTIONIST', 'reception.patil@gravixhealth.demo'
        ).post(
            f'/api/consultations/{self.paid_slot.id}/settle-refund/',
            {'refund_utr': '111122223333'},
            format='json',
        )
        self.assertEqual(settled.status_code, 200)

        second_slot = ConsultationSlot.objects.create(
            patient=self.meera,
            doctor=self.patil,
            booking_mode=ConsultationSlot.BookingMode.SCHEDULED_AUDIO,
            slot_time=timezone.now(),
            duration_mins=15,
            payment_status=ConsultationSlot.PaymentStatus.PAID,
            payment_mode=ConsultationSlot.PaymentMode.UPI,
            fee_amount=500,
            utr_number='555566667777',
        )
        self.assertEqual(self._request_refund(patient=self.meera, slot=second_slot).status_code, 200)
        duplicate = self.client_for(
            'RECEPTIONIST', 'reception.patil@gravixhealth.demo'
        ).post(
            f'/api/consultations/{second_slot.id}/settle-refund/',
            {'refund_utr': '111122223333'},
            format='json',
        )
        self.assertEqual(duplicate.status_code, 400)
