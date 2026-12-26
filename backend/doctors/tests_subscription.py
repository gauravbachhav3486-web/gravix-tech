import hashlib
import hmac
import io
import json
import os
from datetime import timedelta
from unittest.mock import patch

from django.core.management import call_command
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from doctors.models import DoctorProfile


def _client(role, email):
    client = APIClient()
    client.credentials(
        HTTP_X_DEMO_ROLE=role,
        HTTP_X_DEMO_USER_EMAIL=email,
    )
    return client


class _FakeResponse:
    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def read(self):
        return json.dumps({
            'id': 'order_GRX_TEST_001',
            'amount': 29900,
            'currency': 'INR',
        }).encode('utf-8')


@override_settings(DEBUG=True)
class DoctorSubscriptionTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command('seed_synthetic_data', stdout=io.StringIO())
        cls.patil = DoctorProfile.objects.get(
            email='dr.patil@gravixhealth.demo'
        )

    def setUp(self):
        self.doctor_client = _client('DOCTOR', self.patil.email)
        self.patient_client = _client('PATIENT', 'aarav.kulkarni@demo.gravix')

    def test_seeded_doctor_has_active_30_day_trial_by_default(self):
        self.patil.refresh_from_db()
        self.assertEqual(
            self.patil.subscription_tier,
            DoctorProfile.SubscriptionTier.TRIAL,
        )
        self.assertEqual(
            self.patil.billing_cycle,
            DoctorProfile.BillingCycle.TRIAL,
        )
        self.assertEqual(
            self.patil.subscription_status,
            DoctorProfile.SubscriptionStatus.ACTIVE,
        )
        self.assertTrue(self.patil.subscription_active)
        self.assertGreaterEqual(self.patil.trial_days_remaining, 29)
        self.assertLessEqual(self.patil.trial_days_remaining, 30)

    def test_subscription_detail_exposes_exact_launch_pricing(self):
        response = self.doctor_client.get('/api/doctors/subscription/')
        self.assertEqual(response.status_code, 200)
        data = response.data
        self.assertEqual(data['subscription_tier'], 'TRIAL')
        self.assertTrue(data['subscription_active'])
        self.assertEqual(
            data['plans']['STARTER']['prices'],
            {'MONTHLY': 199, 'HALF_YEARLY': 499, 'ANNUAL': 799},
        )
        self.assertEqual(
            data['plans']['PRO']['prices'],
            {'MONTHLY': 299, 'HALF_YEARLY': 699, 'ANNUAL': 999},
        )
        self.assertEqual(
            data['plans']['HOSPITAL']['prices'],
            {'MONTHLY': 499, 'HALF_YEARLY': 799, 'ANNUAL': 999},
        )

    def test_activation_extends_by_30_180_or_365_days(self):
        for tier, cycle, days in [
            ('STARTER', 'MONTHLY', 30),
            ('PRO', 'HALF_YEARLY', 180),
            ('HOSPITAL', 'ANNUAL', 365),
        ]:
            with self.subTest(tier=tier, cycle=cycle):
                before = timezone.now()
                previous_expiry = self.patil.subscription_expires_at
                response = self.doctor_client.post(
                    '/api/doctors/subscription/activate/',
                    {
                        'tier': tier,
                        'cycle': cycle,
                        'payment_ref': f'UPI{tier}{cycle}987654',
                    },
                    format='json',
                )
                self.assertEqual(response.status_code, 200)
                self.patil.refresh_from_db()
                self.assertEqual(self.patil.subscription_tier, tier)
                self.assertEqual(self.patil.billing_cycle, cycle)
                self.assertEqual(
                    self.patil.subscription_status,
                    DoctorProfile.SubscriptionStatus.ACTIVE,
                )
                self.assertTrue(self.patil.subscription_active)
                base = max(before, previous_expiry or before)
                expected = base + timedelta(days=days)
                self.assertAlmostEqual(
                    self.patil.subscription_expires_at.timestamp(),
                    expected.timestamp(),
                    delta=60,
                )
                self.assertEqual(response.data['plan']['days'], days)

    def test_activation_rejects_invalid_plans_and_patient_role(self):
        invalid = self.doctor_client.post(
            '/api/doctors/subscription/activate/',
            {'tier': 'GOLD', 'cycle': 'MONTHLY', 'payment_ref': 'UPI123456789'},
            format='json',
        )
        self.assertEqual(invalid.status_code, 400)

        short_ref = self.doctor_client.post(
            '/api/doctors/subscription/activate/',
            {'tier': 'PRO', 'cycle': 'MONTHLY', 'payment_ref': '12'},
            format='json',
        )
        self.assertEqual(short_ref.status_code, 400)

        denied = self.patient_client.post(
            '/api/doctors/subscription/activate/',
            {'tier': 'PRO', 'cycle': 'MONTHLY', 'payment_ref': 'UPI123456789'},
            format='json',
        )
        self.assertEqual(denied.status_code, 403)

    def test_create_order_handles_missing_and_configured_razorpay(self):
        with patch.dict(os.environ, {'RAZORPAY_KEY_ID': '', 'RAZORPAY_KEY_SECRET': ''}, clear=False):
            missing = self.doctor_client.post(
                '/api/doctors/subscription/create-order/',
                {'tier': 'PRO', 'cycle': 'MONTHLY'},
                format='json',
            )
            self.assertEqual(missing.status_code, 503)
            self.assertFalse(missing.data['razorpay_configured'])

        env = {
            'RAZORPAY_KEY_ID': 'rzp_test_grx_key',
            'RAZORPAY_KEY_SECRET': 'rzp_test_grx_secret',
        }
        with patch.dict(os.environ, env, clear=False):
            with patch('doctors.subscriptions.request.urlopen', return_value=_FakeResponse()):
                created = self.doctor_client.post(
                    '/api/doctors/subscription/create-order/',
                    {'tier': 'PRO', 'cycle': 'MONTHLY'},
                    format='json',
                )
            self.assertEqual(created.status_code, 200)
            self.assertEqual(created.data['key_id'], 'rzp_test_grx_key')
            self.assertEqual(created.data['order_id'], 'order_GRX_TEST_001')
            self.assertEqual(created.data['amount'], 29900)
            self.assertEqual(created.data['amount_inr'], 299)
            self.assertEqual(created.data['days'], 30)

    def test_razorpay_signature_is_verified_for_configured_account(self):
        env = {
            'RAZORPAY_KEY_ID': 'rzp_test_grx_key',
            'RAZORPAY_KEY_SECRET': 'rzp_test_grx_secret',
        }
        order_id = 'order_GRX_TEST_001'
        payment_id = 'pay_GRX_TEST_001'
        body = f'{order_id}|{payment_id}'.encode('utf-8')
        signature = hmac.new(
            b'rzp_test_grx_secret', body, hashlib.sha256
        ).hexdigest()

        with patch.dict(os.environ, env, clear=False):
            bad = self.doctor_client.post(
                '/api/doctors/subscription/activate/',
                {
                    'tier': 'PRO',
                    'cycle': 'MONTHLY',
                    'payment_ref': payment_id,
                    'razorpay_order_id': order_id,
                    'razorpay_payment_id': payment_id,
                    'razorpay_signature': 'invalid',
                },
                format='json',
            )
            self.assertEqual(bad.status_code, 400)

            good = self.doctor_client.post(
                '/api/doctors/subscription/activate/',
                {
                    'tier': 'PRO',
                    'cycle': 'MONTHLY',
                    'payment_ref': payment_id,
                    'razorpay_order_id': order_id,
                    'razorpay_payment_id': payment_id,
                    'razorpay_signature': signature,
                },
                format='json',
            )
            self.assertEqual(good.status_code, 200)
            self.assertEqual(good.data['subscription_tier'], 'PRO')
