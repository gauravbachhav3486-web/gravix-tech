import io
import json
import tempfile
from pathlib import Path
from unittest.mock import patch

from django.core.management import call_command
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from consultations.services import (
    fetch_openfda_medicines,
    fetch_rxnorm_medicines,
)
from doctors.models import DoctorProfile

from .models import MedicineCatalog

REQUIRED_MEDICINES = [
    'Calpol 250mg/5ml Syrup',
    'Augmentin DDS Syrup',
    'Azithral Liquid 200mg/5ml',
    'Ascoril LS Syrup',
    'Ascoril D Plus Syrup',
    'Benadryl Cough Formula Syrup',
    'Grilinctus Syrup',
    'T-Minic Oral Drops & Syrup',
    'Sinarest Syrup',
    'Meftal-P Suspension',
    'Ibugesic Plus Suspension',
    'Ondem Syrup',
    'Domstal Suspension',
    'Cyclopam Suspension',
    'Rantac Syrup',
    'Digene Gel Syrup',
    'Cremaffin Plus Syrup',
    'Liv.52 Syrup',
    'Septilin Syrup',
    'Neeri Syrup',
    'Dolo 650',
    'Augmentin 625 Duo',
    'Pan-D',
    'Pantocid 40',
    'Montair LC',
    'Telma 40',
    'Glycomet-GP 2',
    'Atorva 10',
    'Thyronorm 50mcg',
]


def _client(role, email):
    client = APIClient()
    client.credentials(
        HTTP_X_DEMO_ROLE=role,
        HTTP_X_DEMO_USER_EMAIL=email,
    )
    return client


@override_settings(DEBUG=True)
class RegisteredMedicineCatalogTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command('seed_synthetic_data', stdout=io.StringIO())
        cls.patil = DoctorProfile.objects.get(email='dr.patil@gravixhealth.demo')

    def test_registered_seed_has_over_300_verified_medicines(self):
        registered = MedicineCatalog.objects.filter(is_registered=True)
        self.assertGreaterEqual(registered.count(), 300)
        self.assertEqual(registered.filter(regulatory_authority='').count(), 0)
        names = set(registered.values_list('brand_name', flat=True))
        for brand in REQUIRED_MEDICINES:
            self.assertIn(brand, names)
        calpol = registered.get(brand_name='Calpol 250mg/5ml Syrup')
        self.assertEqual(calpol.dosage_form, 'SYRUP')
        self.assertEqual(calpol.regulatory_authority, 'CDSCO India')
        self.assertTrue(calpol.is_pediatric_friendly)
        self.assertEqual(calpol.strength, calpol.default_strength)
        self.assertEqual(calpol.system, calpol.medical_system)
        ayush = registered.get(brand_name='Liv.52 Syrup')
        self.assertEqual(ayush.regulatory_authority, 'AYUSH Govt')

    def test_search_excludes_unregistered_medicines(self):
        MedicineCatalog.objects.filter(brand_name='Dolo 650').update(is_registered=False)
        client = _client('DOCTOR', self.patil.email)
        response = client.get(
            '/api/consultations/medicines/search/',
            {'q': 'Dolo', 'mode': 'IN_CLINIC'},
        )
        self.assertEqual(response.status_code, 200)
        self.assertNotIn('Dolo 650', [item['brand_name'] for item in response.data])
        self.assertTrue(all(item['is_registered'] for item in response.data))
        dolo = MedicineCatalog.objects.get(brand_name='Dolo 650')
        self.assertIn('is_registered', dolo.__dict__)

    def test_catalog_serializer_exposes_registry_and_dosage_fields(self):
        client = _client('DOCTOR', self.patil.email)
        response = client.get(
            '/api/consultations/medicines/search/',
            {'q': 'Calpol 250mg/5ml Syrup', 'mode': 'IN_CLINIC'},
        )
        self.assertEqual(response.status_code, 200)
        item = next(
            record for record in response.data
            if record['brand_name'] == 'Calpol 250mg/5ml Syrup'
        )
        self.assertTrue(item['is_registered'])
        self.assertEqual(item['regulatory_authority'], 'CDSCO India')
        self.assertEqual(item['dosage_form'], 'SYRUP')
        self.assertEqual(item['strength'], '250 mg/5 ml')
        self.assertEqual(item['system'], 'ALLOPATHY')
        self.assertEqual(item['default_dosage'], '5 ml')
        self.assertEqual(item['default_duration'], '5 days')
        self.assertTrue(item['default_instructions'])

    def test_import_medicines_csv_sets_registered_true(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            csv_path = Path(temp_dir) / 'cdsco_import.csv'
            csv_path.write_text(
                'brand_name,generic_salt,dosage_form,strength,system,regulatory_authority,registration_code\n'
                'Official Test Syrup,Paracetamol,SYRUP,120 mg/5 ml,ALLOPATHY,CDSCO India,CDSCO-TEST-001\n',
                encoding='utf-8',
            )
            out = io.StringIO()
            call_command('import_medicines', '--file', str(csv_path), stdout=out)
            self.assertIn('Imported 1 registered medicines', out.getvalue())
        medicine = MedicineCatalog.objects.get(brand_name='Official Test Syrup')
        self.assertTrue(medicine.is_registered)
        self.assertEqual(medicine.regulatory_authority, 'CDSCO India')
        self.assertEqual(medicine.registration_code, 'CDSCO-TEST-001')
        self.assertEqual(medicine.dosage_form, 'SYRUP')
        self.assertEqual(medicine.default_strength, '120 mg/5 ml')

    def test_rxnorm_results_are_tagged_us_fda_rxnorm(self):
        payload = {'approximateGroup': {'candidate': [{'rxcui': '198440', 'name': 'Acetaminophen 650 MG Oral Tablet'}]}}
        with patch('consultations.services.request.urlopen', return_value=io.BytesIO(json.dumps(payload).encode('utf-8'))):
            results = fetch_rxnorm_medicines('acetaminophen')
        self.assertEqual(len(results), 1)
        self.assertEqual(results[0]['regulatory_authority'], 'US FDA / RxNorm')
        self.assertTrue(results[0]['is_registered'])
        self.assertEqual(results[0]['registration_code'], 'RxNorm:198440')

    def test_openfda_results_are_tagged_us_fda_rxnorm(self):
        payload = {
            'results': [
                {
                    'brand_name': 'Tylenol',
                    'generic_name': 'Acetaminophen',
                    'dosage_form': 'TABLET',
                    'strength': '650 MG',
                    'product_ndc': '00093-4001',
                }
            ]
        }
        with patch('consultations.services.request.urlopen', return_value=io.BytesIO(json.dumps(payload).encode('utf-8'))):
            results = fetch_openfda_medicines('tylenol')
        self.assertEqual(len(results), 1)
        self.assertEqual(results[0]['regulatory_authority'], 'US FDA / RxNorm')
        self.assertTrue(results[0]['is_registered'])
        self.assertEqual(results[0]['registration_code'], 'NDC:00093-4001')

    def test_international_search_flag_appends_tagged_results(self):
        payload = {'approximateGroup': {'candidate': [{'rxcui': '999999', 'name': 'Global Registered Tablet 10 MG'}]}}
        client = _client('DOCTOR', self.patil.email)
        with patch('consultations.services.request.urlopen', return_value=io.BytesIO(json.dumps(payload).encode('utf-8'))):
            response = client.get(
                '/api/consultations/medicines/search/',
                {'q': 'Global Registered Tablet', 'mode': 'IN_CLINIC', 'international': '1'},
            )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data), 1)
        self.assertEqual(response.data[0]['regulatory_authority'], 'US FDA / RxNorm')
        self.assertTrue(response.data[0]['is_registered'])
