import base64
import hashlib
import hmac
import json
import os
from datetime import timedelta

from django.utils import timezone
from urllib import error, request

TRIAL_DAYS = 30

CYCLE_DAYS = {
    'MONTHLY': 30,
    'HALF_YEARLY': 180,
    'ANNUAL': 365,
}

LAUNCH_PLANS = {
    'STARTER': {
        'name': 'Clinic Starter',
        'currency': 'INR',
        'prices': {
            'MONTHLY': 199,
            'HALF_YEARLY': 499,
            'ANNUAL': 799,
        },
    },
    'PRO': {
        'name': 'Clinic Pro',
        'currency': 'INR',
        'prices': {
            'MONTHLY': 299,
            'HALF_YEARLY': 699,
            'ANNUAL': 999,
        },
    },
    'HOSPITAL': {
        'name': 'Hospital Hub',
        'currency': 'INR',
        'prices': {
            'MONTHLY': 499,
            'HALF_YEARLY': 799,
            'ANNUAL': 999,
        },
    },
}


def default_trial_ends_at():
    return timezone.now() + timedelta(days=TRIAL_DAYS)


def plan_details(tier, cycle):
    plan = LAUNCH_PLANS.get(tier)
    if plan is None or cycle not in plan['prices']:
        return None
    return {
        'tier': tier,
        'cycle': cycle,
        'name': plan['name'],
        'currency': plan['currency'],
        'amount_inr': plan['prices'][cycle],
        'amount_paise': plan['prices'][cycle] * 100,
        'days': CYCLE_DAYS[cycle],
    }


def razorpay_credentials():
    key_id = (os.getenv('RAZORPAY_KEY_ID') or '').strip()
    key_secret = (os.getenv('RAZORPAY_KEY_SECRET') or '').strip()
    return key_id, key_secret


def create_razorpay_order(*, tier, cycle, doctor_id, email):
    key_id, key_secret = razorpay_credentials()
    if not key_id or not key_secret:
        return None, 'Razorpay is not configured on this server.'

    details = plan_details(tier, cycle)
    if details is None:
        return None, 'Unsupported subscription plan.'

    payload = json.dumps({
        'amount': details['amount_paise'],
        'currency': 'INR',
        'receipt': f'grx-{doctor_id}-{cycle.lower()}',
        'notes': {
            'tier': tier,
            'cycle': cycle,
            'doctor_id': str(doctor_id),
            'email': email,
        },
    }).encode('utf-8')
    auth = base64.b64encode(f'{key_id}:{key_secret}'.encode('utf-8')).decode('ascii')
    req = request.Request(
        'https://api.razorpay.com/v1/orders',
        data=payload,
        headers={
            'Authorization': f'Basic {auth}',
            'Content-Type': 'application/json',
        },
        method='POST',
    )
    try:
        with request.urlopen(req, timeout=10) as response:
            order = json.loads(response.read().decode('utf-8'))
    except (error.URLError, error.HTTPError, TimeoutError, ValueError) as exc:
        return None, f'Could not create Razorpay order: {exc}'

    return {
        'key_id': key_id,
        'order_id': order.get('id', ''),
        'amount': order.get('amount', details['amount_paise']),
        'currency': order.get('currency', 'INR'),
        'tier': tier,
        'cycle': cycle,
        'plan_name': details['name'],
        'amount_inr': details['amount_inr'],
        'days': details['days'],
    }, None


def verify_razorpay_signature(*, order_id, payment_id, signature):
    _, key_secret = razorpay_credentials()
    if not key_secret:
        return True
    expected = hmac.new(
        key_secret.encode('utf-8'),
        f'{order_id}|{payment_id}'.encode('utf-8'),
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(expected, (signature or '').strip())
