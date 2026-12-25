import io

from django.core.management import call_command
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from doctors.models import DoctorProfile
from patients.models import PatientProfile
from super_admin.models import AuditLog

from .models import ConsultationSlot


@override_settings(DEBUG=True)
class DirectUpiPaymentTests(TestCase):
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

    @staticmethod
    def client_for(role, email):
        client = APIClient()
        client.credentials(
            HTTP_X_DEMO_ROLE=role,
            HTTP_X_DEMO_USER_EMAIL=email,
        )
        return client

    def _book(self, payment_mode='UPI', patient=None):
        patient = patient or self.aarav
        return self.client_for('PATIENT', patient.email).post(
            '/api/consultations/book/',
            {
                'doctor_id': str(self.patil.id),
                'booking_mode': 'SCHEDULED_AUDIO',
                'slot_time': timezone.now().isoformat(),
                'duration_mins': 15,
                'payment_mode': payment_mode,
                'amount_inr': 500,
            },
            format='json',
        )

    def test_clinic_upi_id_is_public_and_validated(self):
        doctor_client = self.client_for('DOCTOR', self.patil.email)
        workspace = doctor_client.get('/api/doctors/me/workspace/')
        self.assertEqual(workspace.status_code, 200)
        self.assertEqual(workspace.data['clinic_upi_id'], 'patilclinic@okicici')

        invalid = doctor_client.patch(
            '/api/doctors/me/workspace/',
            {'clinic_upi_id': 'not-a-upi-id'},
            format='json',
        )
        self.assertEqual(invalid.status_code, 400)

        valid = doctor_client.patch(
            '/api/doctors/me/workspace/',
            {'clinic_upi_id': 'clinic.payments@okicici'},
            format='json',
        )
        self.assertEqual(valid.status_code, 200)
        self.assertEqual(valid.data['clinic_upi_id'], 'clinic.payments@okicici')

        public = APIClient().get('/api/doctors/clinic/patil-orthopedic-clinic/')
        self.assertEqual(public.status_code, 200)
        self.assertEqual(public.data['clinic_upi_id'], 'clinic.payments@okicici')

    def test_booking_returns_clinic_upi_and_creates_pending_payment(self):
        response = self._book()
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data['payment_status'], 'PENDING')
        self.assertEqual(response.data['payment_mode'], 'UPI')
        self.assertEqual(response.data['fee_amount'], 500)
        self.assertEqual(response.data['amount_inr'], '500.00')
        self.assertEqual(response.data['clinic_upi_id'], 'patilclinic@okicici')
        self.assertEqual(response.data['clinic_name'], 'Patil Orthopaedic Clinic')
        self.assertIsNone(response.data['utr_number'])

    def test_patient_submits_valid_unique_utr_and_ownership_is_enforced(self):
        created = self._book()
        slot_id = created.data['id']

        invalid = self.client_for('PATIENT', self.aarav.email).post(
            f'/api/consultations/{slot_id}/submit-upi/',
            {'utr_number': '12345'},
            format='json',
        )
        self.assertEqual(invalid.status_code, 400)

        submitted = self.client_for('PATIENT', self.aarav.email).post(
            f'/api/consultations/{slot_id}/submit-upi/',
            {'utr_number': '123456789012'},
            format='json',
        )
        self.assertEqual(submitted.status_code, 200)
        self.assertEqual(
            submitted.data['payment_status'],
            ConsultationSlot.PaymentStatus.UPI_VERIFICATION_PENDING,
        )
        self.assertEqual(submitted.data['utr_number'], '123456789012')
        self.assertTrue(
            AuditLog.objects.filter(
                action_type='CONSULTATION_UPI_SUBMITTED',
                target_resource_type='ConsultationSlot',
            ).exists()
        )

        other_patient = self.client_for('PATIENT', self.meera.email).post(
            f'/api/consultations/{slot_id}/submit-upi/',
            {'utr_number': '999999999999'},
            format='json',
        )
        self.assertEqual(other_patient.status_code, 403)

        duplicate = self._book(patient=self.meera)
        duplicate_slot_id = duplicate.data['id']
        duplicate_response = self.client_for(
            'PATIENT', self.meera.email
        ).post(
            f'/api/consultations/{duplicate_slot_id}/submit-upi/',
            {'utr_number': '123456789012'},
            format='json',
        )
        self.assertEqual(duplicate_response.status_code, 400)

    def test_receptionist_confirms_upi_payment_and_clinic_scope_is_enforced(self):
        created = self._book()
        slot_id = created.data['id']
        self.client_for('PATIENT', self.aarav.email).post(
            f'/api/consultations/{slot_id}/submit-upi/',
            {'utr_number': '456789012345'},
            format='json',
        )

        foreign_staff = self.client_for(
            'RECEPTIONIST', 'reception.deshpande@gravixhealth.demo'
        ).post(
            f'/api/consultations/{slot_id}/confirm-payment/',
            {'payment_mode': 'UPI'},
            format='json',
        )
        self.assertEqual(foreign_staff.status_code, 403)

        confirmed = self.client_for(
            'RECEPTIONIST', 'reception.patil@gravixhealth.demo'
        ).post(
            f'/api/consultations/{slot_id}/confirm-payment/',
            {'payment_mode': 'UPI'},
            format='json',
        )
        self.assertEqual(confirmed.status_code, 200)
        self.assertEqual(
            confirmed.data['payment_status'],
            ConsultationSlot.PaymentStatus.PAID,
        )
        self.assertEqual(confirmed.data['utr_number'], '456789012345')
        self.assertEqual(
            confirmed.data['payment_confirmed_by'],
            'reception.patil@gravixhealth.demo',
        )
        self.assertIsNotNone(confirmed.data['payment_confirmed_at'])
        self.assertTrue(
            AuditLog.objects.filter(
                action_type='CONSULTATION_PAYMENT_CONFIRMED',
                target_resource_type='ConsultationSlot',
            ).exists()
        )

    def test_cash_payment_is_recorded_without_a_utr(self):
        created = self._book(payment_mode='CASH', patient=self.meera)
        slot_id = created.data['id']

        confirmed = self.client_for(
            'RECEPTIONIST', 'reception.patil@gravixhealth.demo'
        ).post(
            f'/api/consultations/{slot_id}/confirm-payment/',
            {'payment_mode': 'CASH'},
            format='json',
        )
        self.assertEqual(confirmed.status_code, 200)
        self.assertEqual(
            confirmed.data['payment_status'],
            ConsultationSlot.PaymentStatus.PAID,
        )
        self.assertEqual(
            confirmed.data['payment_mode'],
            ConsultationSlot.PaymentMode.CASH,
        )
        self.assertIsNone(confirmed.data['utr_number'])

    def test_daily_ledger_is_scoped_and_totals_cash_upi_and_pending(self):
        meera_slot = ConsultationSlot.objects.get(
            patient=self.meera,
            doctor=self.patil,
            booking_mode=ConsultationSlot.BookingMode.CLINIC_QR_WALKIN,
        )
        meera_slot.payment_mode = ConsultationSlot.PaymentMode.CASH
        meera_slot.payment_status = ConsultationSlot.PaymentStatus.PENDING
        meera_slot.fee_amount = 500
        meera_slot.utr_number = None
        meera_slot.save(
            update_fields=[
                'payment_mode',
                'payment_status',
                'fee_amount',
                'utr_number',
            ]
        )

        upi_created = self._book()
        upi_created_id = upi_created.data['id']
        self.client_for('PATIENT', self.aarav.email).post(
            f'/api/consultations/{upi_created_id}/submit-upi/',
            {'utr_number': '222233334444'},
            format='json',
        )
        self.client_for(
            'RECEPTIONIST', 'reception.patil@gravixhealth.demo'
        ).post(
            f'/api/consultations/{upi_created_id}/confirm-payment/',
            {'payment_mode': 'UPI'},
            format='json',
        )

        cash_created = self._book(payment_mode='CASH', patient=self.meera)
        self.client_for(
            'RECEPTIONIST', 'reception.patil@gravixhealth.demo'
        ).post(
            f'/api/consultations/{cash_created.data["id"]}/confirm-payment/',
            {'payment_mode': 'CASH'},
            format='json',
        )
        self.client_for(
            'RECEPTIONIST', 'reception.patil@gravixhealth.demo'
        ).post(
            f'/api/consultations/{meera_slot.id}/confirm-payment/',
            {'payment_mode': 'CASH'},
            format='json',
        )

        ledger = self.client_for(
            'RECEPTIONIST', 'reception.patil@gravixhealth.demo'
        ).get('/api/consultations/daily-ledger/')
        self.assertEqual(ledger.status_code, 200)
        self.assertEqual(ledger.data['date'], timezone.localdate().isoformat())
        self.assertGreaterEqual(ledger.data['total_appointments'], 4)
        self.assertEqual(ledger.data['upi_collected'], 1000)
        self.assertEqual(ledger.data['cash_collected'], 1000)
        self.assertEqual(ledger.data['pending_amount'], 0)
        self.assertEqual(ledger.data['upi_pending_count'], 0)

        patient_ledger = self.client_for('PATIENT', self.aarav.email).get(
            '/api/consultations/daily-ledger/'
        )
        self.assertEqual(patient_ledger.status_code, 403)
