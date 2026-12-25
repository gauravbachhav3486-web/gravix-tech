import io
import json
import tempfile
from pathlib import Path
from unittest.mock import MagicMock, patch
from urllib.error import URLError
from urllib.parse import parse_qs, quote_plus, unquote_plus, urlparse

from django.core.cache import cache
from django.core.management import call_command
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from . import india_clinics_catalog as clinic_catalog
from .models import (
    ClinicWorkspace,
    DoctorProfile,
    PublicClinicDirectory,
    build_google_maps_search_url,
)
from .services import list_doctors


def catalog_directory_rows(rows):
    return [row for row in rows if row.get('source') == 'catalog']


def assert_catalog_maps_urls(test_case, rows):
    for row in rows:
        test_case.assertEqual(
            row['google_maps_url'],
            build_google_maps_search_url(
                row['name'],
                row['address'],
                row['city'],
                row['state'],
            ),
            row['name'],
        )
        if 'claim_prefill' in row:
            test_case.assertEqual(
                row['claim_prefill']['google_maps_url'],
                row['google_maps_url'],
            )


@override_settings(DEBUG=True)
class DoctorDirectoryFilterTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.ivf = DoctorProfile.objects.create(
            full_name='Dr. Kavita Deshpande',
            email='dr.kavita.deshpande@example.test',
            medical_system=DoctorProfile.MedicalSystem.ALLOPATHY,
            specialty='IVF & Fertility Specialist (Reproductive Medicine)',
            clinic_city='Pune',
            council_reg_no='TEST-IVF-001',
            verification_status=DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN,
        )
        cls.cardio = DoctorProfile.objects.create(
            full_name='Dr. Imran Shaikh',
            email='dr.imran@example.test',
            medical_system=DoctorProfile.MedicalSystem.ALLOPATHY,
            specialty='Cardiologist',
            clinic_city='Mumbai',
            council_reg_no='TEST-CARDIO-001',
            verification_status=DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN,
        )
        cls.ayurveda = DoctorProfile.objects.create(
            full_name='Dr. A. Deshmukh',
            email='dr.deshmukh@example.test',
            medical_system=DoctorProfile.MedicalSystem.AYURVEDA,
            specialty='Ayurveda (BAMS)',
            clinic_city='Nashik',
            council_reg_no='TEST-AYUR-001',
            verification_status=DoctorProfile.VerificationStatus.PENDING,
        )

    def test_medical_system_filter_is_case_insensitive(self):
        names = list(
            list_doctors(medical_system='allopathy').values_list('full_name', flat=True)
        )
        self.assertCountEqual(names, ['Dr. Kavita Deshpande', 'Dr. Imran Shaikh'])

    def test_specialty_filter_uses_icontains(self):
        names = list(list_doctors(specialty='ivf').values_list('full_name', flat=True))
        self.assertEqual(names, ['Dr. Kavita Deshpande'])

    def test_search_filter_matches_name_specialty_and_city(self):
        self.assertEqual(
            list(list_doctors(search='imran').values_list('full_name', flat=True)),
            ['Dr. Imran Shaikh'],
        )
        self.assertEqual(
            list(list_doctors(search='cardio').values_list('full_name', flat=True)),
            ['Dr. Imran Shaikh'],
        )
        self.assertEqual(
            list(list_doctors(search='nashik').values_list('full_name', flat=True)),
            ['Dr. A. Deshmukh'],
        )

    def test_api_accepts_directory_filter_query_params(self):
        client = APIClient()
        client.credentials(HTTP_X_DEMO_ROLE='PATIENT')
        response = client.get(
            '/api/doctors/',
            {
                'medical_system': 'ALLOPATHY',
                'specialty': 'Cardiologist',
            },
        )
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        rows = payload['results'] if isinstance(payload, dict) else payload
        self.assertEqual([row['full_name'] for row in rows], ['Dr. Imran Shaikh'])


@override_settings(DEBUG=True)
class IndiaDirectoryAPITests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.patil = DoctorProfile.objects.create(
            full_name='Dr. R. Patil',
            email='dr.patil.india@example.test',
            medical_system=DoctorProfile.MedicalSystem.ALLOPATHY,
            specialty='Orthopaedic Surgeon',
            clinic_city='Pune',
            council_reg_no='INDIA-PATIL-001',
            verification_status=(
                DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN
            ),
        )
        cls.patil_clinic = ClinicWorkspace.objects.create(
            doctor=cls.patil,
            clinic_name='Patil Orthopaedic Clinic',
            address='FC Road, Pune',
            state='Maharashtra',
            district='Pune',
            taluka='Haveli',
            city='Pune',
            consultation_fee=500,
        )

        cls.vaidya = DoctorProfile.objects.create(
            full_name='Dr. A. Vaidya',
            email='dr.vaidya.india@example.test',
            medical_system=DoctorProfile.MedicalSystem.AYURVEDA,
            specialty='Ayurveda Physician',
            clinic_city='Malegaon',
            council_reg_no='INDIA-AYUR-001',
            verification_status=(
                DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN
            ),
        )
        cls.vaidya_clinic = ClinicWorkspace.objects.create(
            doctor=cls.vaidya,
            clinic_name='Vaidya Ayurveda Kendra',
            address='Market Road, Malegaon',
            state='Maharashtra',
            district='Nashik',
            taluka='Malegaon',
            city='Malegaon',
            consultation_fee=350,
        )

        cls.dentist = DoctorProfile.objects.create(
            full_name='Dr. Meera Shah',
            email='dr.meera.india@example.test',
            medical_system=DoctorProfile.MedicalSystem.DENTISTRY,
            specialty='Dental Surgeon',
            clinic_city='Mumbai',
            council_reg_no='INDIA-DENTAL-001',
            verification_status=(
                DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN
            ),
        )
        cls.dental_clinic = ClinicWorkspace.objects.create(
            doctor=cls.dentist,
            clinic_name='Meera Dental Care',
            address='Dadar, Mumbai',
            state='Maharashtra',
            district='Mumbai',
            taluka='Mumbai',
            city='Mumbai',
            consultation_fee=400,
        )

        cls.pending = DoctorProfile.objects.create(
            full_name='Dr. Pending Profile',
            email='dr.pending.india@example.test',
            medical_system=DoctorProfile.MedicalSystem.ALLOPATHY,
            specialty='General Physician',
            clinic_city='Pune',
            council_reg_no='INDIA-PENDING-001',
            verification_status=DoctorProfile.VerificationStatus.PENDING,
        )
        cls.pending_clinic = ClinicWorkspace.objects.create(
            doctor=cls.pending,
            clinic_name='Pending Pune Clinic',
            address='Pune',
            state='Maharashtra',
            district='Pune',
            taluka='Haveli',
            city='Pune',
        )

    def setUp(self):
        cache.clear()
        env_patcher = patch.dict('os.environ', {'GOOGLE_PLACES_API_KEY': ''})
        env_patcher.start()
        self.addCleanup(env_patcher.stop)
        self.client = APIClient()

    @staticmethod
    def _mock_response(payload):
        response = MagicMock()
        response.read.return_value = json.dumps(payload).encode('utf-8')
        return response

    @patch('urllib.request.urlopen', side_effect=TimeoutError)
    def test_filters_verified_clinics_by_location_and_excludes_unapproved(
        self,
        mock_urlopen,
    ):
        response = self.client.get(
            '/api/doctors/india-directory/',
            {
                'state': 'maharashtra',
                'district': 'pune',
                'taluka': 'haveli',
                'city': 'PUNE',
            },
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(
            set(payload),
            {
                'resolved_location',
                'verified_clinics',
                'public_map_clinics',
                'exact_google_maps_search_url',
            },
        )
        self.assertIsNone(payload['exact_google_maps_search_url'])
        self.assertEqual(
            payload['resolved_location'],
            {
                'label': 'Pune, Haveli, Maharashtra',
                'area': 'Pune',
                'taluka': 'Haveli',
                'district': 'Pune',
                'state': 'Maharashtra',
                'pincode': '',
            },
        )
        public_rows = payload['public_map_clinics']
        pune_catalog = catalog_directory_rows(public_rows)
        self.assertEqual(public_rows, pune_catalog)
        self.assertEqual(
            pune_catalog,
            clinic_catalog.catalog_clinics_for_location(
                state='Maharashtra',
                district='Pune',
                taluka='Haveli',
                city='Pune',
            ),
        )
        self.assertTrue(pune_catalog)
        assert_catalog_maps_urls(self, pune_catalog)
        self.assertEqual(len(payload['verified_clinics']), 1)
        row = payload['verified_clinics'][0]
        self.assertEqual(
            set(row),
            {
                'id',
                'doctor_name',
                'clinic_name',
                'slug',
                'medical_system',
                'specialty',
                'council_reg_no',
                'state',
                'district',
                'taluka',
                'city',
                'address',
                'google_maps_url',
                'consultation_fee',
                'verified',
            },
        )
        self.assertEqual(row['id'], str(self.patil_clinic.id))
        self.assertEqual(row['doctor_name'], 'Dr. R. Patil')
        self.assertEqual(row['clinic_name'], 'Patil Orthopaedic Clinic')
        self.assertEqual(row['slug'], self.patil_clinic.slug)
        self.assertEqual(row['medical_system'], 'ALLOPATHY')
        self.assertEqual(row['state'], 'Maharashtra')
        self.assertEqual(row['district'], 'Pune')
        self.assertEqual(row['taluka'], 'Haveli')
        self.assertEqual(row['city'], 'Pune')
        self.assertEqual(row['consultation_fee'], 500)
        self.assertTrue(row['verified'])
        self.assertTrue(row['google_maps_url'].startswith(
            'https://www.google.com/maps/search/?api=1&query='
        ))
        self.assertGreaterEqual(mock_urlopen.call_count, 1)
        self.assertEqual(mock_urlopen.call_args.kwargs['timeout'], 8)

    @patch('urllib.request.urlopen', side_effect=TimeoutError)
    def test_location_filters_support_partial_and_broad_matches(
        self,
        mock_urlopen,
    ):
        for params in (
            {'city': 'Malegaon Camp'},
            {'taluka': 'Malegaon Taluka'},
            {'district': 'Nashik District'},
            {'city': 'Mal'},
        ):
            with self.subTest(params=params):
                response = self.client.get(
                    '/api/doctors/india-directory/',
                    params,
                )
                self.assertEqual(response.status_code, 200)
                self.assertEqual(
                    [
                        row['clinic_name']
                        for row in response.json()['verified_clinics']
                    ],
                    ['Vaidya Ayurveda Kendra'],
                )

    @patch('urllib.request.urlopen')
    def test_filters_by_system_keyword_and_all(self, mock_urlopen):
        ayurveda_response = self.client.get(
            '/api/doctors/india-directory/',
            {'state': 'ALL', 'system': 'ayurveda'},
        )
        self.assertEqual(ayurveda_response.status_code, 200)
        self.assertEqual(
            [
                row['clinic_name']
                for row in ayurveda_response.json()['verified_clinics']
            ],
            ['Vaidya Ayurveda Kendra'],
        )

        dental_response = self.client.get(
            '/api/doctors/india-directory/',
            {'system': 'DENTAL'},
        )
        self.assertEqual(
            [
                row['clinic_name']
                for row in dental_response.json()['verified_clinics']
            ],
            ['Meera Dental Care'],
        )

        search_response = self.client.get(
            '/api/doctors/india-directory/',
            {'search': 'orthopaedic'},
        )
        self.assertEqual(
            [
                row['clinic_name']
                for row in search_response.json()['verified_clinics']
            ],
            ['Patil Orthopaedic Clinic'],
        )

        all_response = self.client.get(
            '/api/doctors/india-directory/',
            {'system': 'ALL'},
        )
        self.assertEqual(
            {
                row['clinic_name']
                for row in all_response.json()['verified_clinics']
            },
            {
                'Patil Orthopaedic Clinic',
                'Vaidya Ayurveda Kendra',
                'Meera Dental Care',
            },
        )
        self.assertEqual(mock_urlopen.call_count, 0)

    @patch('urllib.request.urlopen', side_effect=TimeoutError('offline'))
    def test_district_filter_includes_clinics_in_other_talukas(
        self,
        mock_urlopen,
    ):
        response = self.client.get(
            '/api/doctors/india-directory/',
            {'state': 'Maharashtra', 'district': 'Nashik'},
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(
            [
                row['clinic_name']
                for row in payload['verified_clinics']
            ],
            ['Vaidya Ayurveda Kendra'],
        )
        public_rows = payload['public_map_clinics']
        self.assertEqual(public_rows, catalog_directory_rows(public_rows))
        self.assertTrue(public_rows)
        self.assertEqual(public_rows[0]['name'], 'Kilbil Balrugnalaya')
        self.assertEqual(
            {
                row['district']
                for row in public_rows
            },
            {'Nashik'},
        )
        assert_catalog_maps_urls(self, public_rows)
        self.assertEqual(mock_urlopen.call_count, 1)

    @patch('urllib.request.urlopen', side_effect=TimeoutError)
    def test_q_searches_all_approved_doctors_across_selected_city(
        self,
        mock_urlopen,
    ):
        cases = (
            ({'q': 'Meera', 'city': 'Pune'}, 'Dr. Meera Shah'),
            ({'q': 'Dental', 'city': 'Pune'}, 'Dr. Meera Shah'),
            ({'q': 'Orthopaedic', 'city': 'Mumbai'}, 'Dr. R. Patil'),
            ({'q': 'INDIA-PATIL-001', 'city': 'Mumbai'}, 'Dr. R. Patil'),
            ({'q': 'Ayurveda', 'city': 'Pune'}, 'Dr. A. Vaidya'),
            ({'q': 'Nashik', 'city': 'Pune'}, 'Dr. A. Vaidya'),
            ({'q': 'Pune', 'city': 'Mumbai'}, 'Dr. R. Patil'),
            ({'q': 'Dr. Patil', 'city': 'Mumbai'}, 'Dr. R. Patil'),
        )
        for params, expected_doctor in cases:
            with self.subTest(params=params):
                response = self.client.get(
                    '/api/doctors/india-directory/',
                    params,
                )
                self.assertEqual(response.status_code, 200)
                payload = response.json()
                self.assertIn(
                    expected_doctor,
                    [
                        row['doctor_name']
                        for row in payload['verified_clinics']
                    ],
                )
                self.assertTrue(
                    all(row['verified'] for row in payload['verified_clinics'])
                )
                public_rows = payload['public_map_clinics']
                self.assertEqual(public_rows, catalog_directory_rows(public_rows))
                assert_catalog_maps_urls(self, public_rows)

    @patch('urllib.request.urlopen', side_effect=TimeoutError)
    def test_search_param_searches_all_approved_doctors_across_city(
        self,
        mock_urlopen,
    ):
        response = self.client.get(
            '/api/doctors/india-directory/',
            {
                'search': 'Dental',
                'state': 'Maharashtra',
                'district': 'Pune',
                'taluka': 'Haveli',
                'city': 'Pune',
            },
        )
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(
            [
                row['doctor_name']
                for row in payload['verified_clinics']
            ],
            ['Dr. Meera Shah'],
        )
        public_rows = payload['public_map_clinics']
        self.assertEqual(
            {
                row['name']
                for row in catalog_directory_rows(public_rows)
            },
            {
                'Dr. D. Y. Patil Dental College & Hospital',
                'Government Dental College & Hospital, Pune',
            },
        )
        assert_catalog_maps_urls(self, public_rows)

    @patch('urllib.request.urlopen', side_effect=TimeoutError)
    def test_q_and_search_exclude_unapproved_doctors(self, mock_urlopen):
        for params in (
            {'q': 'Pending', 'city': 'Pune'},
            {'search': 'Pending', 'city': 'Pune'},
        ):
            with self.subTest(params=params):
                response = self.client.get(
                    '/api/doctors/india-directory/',
                    params,
                )
                self.assertEqual(response.status_code, 200)
                self.assertEqual(
                    response.json()['verified_clinics'],
                    [],
                )

    @patch('urllib.request.urlopen', side_effect=TimeoutError)
    def test_search_sorts_local_city_matches_first(self, mock_urlopen):
        local = DoctorProfile.objects.create(
            full_name='Dr. Local Heart',
            email='dr.local.heart@example.test',
            medical_system=DoctorProfile.MedicalSystem.ALLOPATHY,
            specialty='Cardiologist',
            clinic_city='Pune',
            council_reg_no='INDIA-LOCAL-CARDIO',
            verification_status=(
                DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN
            ),
        )
        ClinicWorkspace.objects.create(
            doctor=local,
            clinic_name='Pune Heart Centre',
            address='Pune',
            state='Maharashtra',
            district='Pune',
            taluka='Haveli',
            city='Pune',
        )
        remote = DoctorProfile.objects.create(
            full_name='Dr. Remote Heart',
            email='dr.remote.heart@example.test',
            medical_system=DoctorProfile.MedicalSystem.ALLOPATHY,
            specialty='Cardiologist',
            clinic_city='Mumbai',
            council_reg_no='INDIA-REMOTE-CARDIO',
            verification_status=(
                DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN
            ),
        )
        ClinicWorkspace.objects.create(
            doctor=remote,
            clinic_name='Mumbai Heart Centre',
            address='Mumbai',
            state='Maharashtra',
            district='Mumbai',
            taluka='Mumbai',
            city='Mumbai',
        )
        for params in (
            {
                'q': 'Cardiologist',
                'state': 'Maharashtra',
                'district': 'Pune',
                'taluka': 'Haveli',
                'city': 'Pune',
            },
            {
                'search': 'Cardiologist',
                'state': 'Maharashtra',
                'district': 'Pune',
                'taluka': 'Haveli',
                'city': 'Pune',
            },
        ):
            with self.subTest(params=params):
                response = self.client.get(
                    '/api/doctors/india-directory/',
                    params,
                )
                self.assertEqual(response.status_code, 200)
                self.assertEqual(
                    [
                        row['clinic_name']
                        for row in response.json()['verified_clinics']
                    ],
                    ['Pune Heart Centre', 'Mumbai Heart Centre'],
                )

    @patch('urllib.request.urlopen')
    def test_public_map_response_is_formatted_deduplicated_and_cached(
        self,
        mock_urlopen,
    ):
        geocode_response = self._mock_response(
            [
                {
                    'lat': '18.5204',
                    'lon': '73.8567',
                    'display_name': 'Pune, Maharashtra, India',
                }
            ]
        )
        overpass_response = self._mock_response(
            {
                'elements': [
                    {
                        'type': 'node',
                        'id': 101,
                        'lat': '18.5300',
                        'lon': '73.8500',
                        'tags': {
                            'name': 'Patil Orthopaedic Clinic',
                            'amenity': 'clinic',
                            'addr:street': 'FC Road',
                            'addr:city': 'Pune',
                        },
                    },
                    {
                        'type': 'node',
                        'id': 202,
                        'lat': '18.5400',
                        'lon': '73.8600',
                        'tags': {
                            'name': 'Sahyadri Multispeciality Hospital',
                            'amenity': 'hospital',
                            'addr:street': 'Karve Road',
                            'addr:city': 'Pune',
                        },
                    },
                    {
                        'type': 'node',
                        'id': 303,
                        'lat': '18.5500',
                        'lon': '73.8700',
                        'tags': {
                            'name': 'Ayurveda Plus Clinic',
                            'amenity': 'clinic',
                            'healthcare:speciality': 'ayurveda',
                            'addr:city': 'Pune',
                        },
                    },
                    {
                        'type': 'node',
                        'id': 404,
                        'tags': {
                            'name': '',
                            'amenity': 'clinic',
                            'addr:city': 'Pune',
                        },
                    },
                ]
            }
        )
        mock_urlopen.side_effect = [geocode_response, overpass_response]
        params = {
            'state': 'Maharashtra',
            'district': 'Pune',
            'taluka': 'Haveli',
            'city': 'Pune',
        }

        response = self.client.get('/api/doctors/india-directory/', params)

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(len(payload['verified_clinics']), 1)
        public_rows = payload['public_map_clinics']
        catalog_rows = catalog_directory_rows(public_rows)
        self.assertEqual(
            catalog_rows,
            clinic_catalog.catalog_clinics_for_location(
                state='Maharashtra',
                district='Pune',
                taluka='Haveli',
                city='Pune',
            ),
        )
        assert_catalog_maps_urls(self, catalog_rows)
        osm_rows = [
            row
            for row in public_rows
            if row['source'] == 'openstreetmap'
        ]
        self.assertEqual(
            [row['name'] for row in osm_rows],
            ['Sahyadri Multispeciality Hospital', 'Ayurveda Plus Clinic'],
        )
        self.assertEqual(public_rows[-len(osm_rows):], osm_rows)
        hospital = osm_rows[0]
        self.assertEqual(
            set(hospital),
            {
                'osm_id',
                'name',
                'specialty',
                'address',
                'city',
                'taluka',
                'district',
                'state',
                'pincode',
                'medical_system',
                'google_maps_url',
                'verified',
                'source',
                'claim_url',
                'claim_prefill',
            },
        )
        self.assertEqual(hospital['osm_id'], 202)
        self.assertEqual(hospital['address'], 'Karve Road, Pune')
        self.assertEqual(hospital['city'], 'Pune')
        self.assertEqual(hospital['taluka'], 'Haveli')
        self.assertEqual(hospital['district'], 'Pune')
        self.assertEqual(hospital['state'], 'Maharashtra')
        self.assertEqual(hospital['medical_system'], 'General Clinic')
        self.assertEqual(
            hospital['google_maps_url'],
            'https://www.google.com/maps/search/?api=1&query=18.5400,73.8600',
        )
        self.assertFalse(hospital['verified'])
        self.assertEqual(hospital['source'], 'openstreetmap')
        self.assertTrue(hospital['specialty'])
        self.assertEqual(hospital['claim_url'], '/doctor-signup?claim=1')
        self.assertEqual(hospital['pincode'], '')
        self.assertEqual(
            hospital['claim_prefill']['google_maps_url'],
            hospital['google_maps_url'],
        )
        self.assertEqual(osm_rows[1]['medical_system'], 'Ayurveda')

        self.assertEqual(mock_urlopen.call_count, 2)
        geocode_call = mock_urlopen.call_args_list[0]
        self.assertEqual(geocode_call.kwargs['timeout'], 8)
        geocode_request = geocode_call.args[0]
        self.assertIn(
            'GRAVIX-TECH-Directory',
            geocode_request.get_header('User-agent'),
        )
        self.assertIn('nominatim.openstreetmap.org/search', geocode_request.full_url)
        self.assertIn('countrycodes=in', geocode_request.full_url)
        self.assertIn('Pune', geocode_request.full_url)
        self.assertIn('Maharashtra', geocode_request.full_url)
        overpass_call = mock_urlopen.call_args_list[1]
        self.assertEqual(overpass_call.kwargs['timeout'], 8)
        self.assertIn('overpass-api.de/api/interpreter', overpass_call.args[0].full_url)

        cached_response = self.client.get(
            '/api/doctors/india-directory/',
            params,
        )
        self.assertEqual(cached_response.status_code, 200)
        self.assertEqual(
            cached_response.json()['public_map_clinics'],
            public_rows,
        )
        self.assertEqual(mock_urlopen.call_count, 2)

    @patch('urllib.request.urlopen')
    def test_public_map_timeout_and_invalid_json_return_catalog_clinics(
        self,
        mock_urlopen,
    ):
        invalid_response = MagicMock()
        invalid_response.read.return_value = b'not-json'
        mock_urlopen.side_effect = [TimeoutError('timed out'), invalid_response]
        pune_catalog = clinic_catalog.catalog_clinics_for_location(
            state='Maharashtra',
            district='Pune',
        )

        timeout_response = self.client.get(
            '/api/doctors/india-directory/',
            {
                'state': 'Maharashtra',
                'district': 'Pune',
                'city': 'Timeout Nagar',
            },
        )
        self.assertEqual(timeout_response.status_code, 200)
        timeout_rows = timeout_response.json()['public_map_clinics']
        self.assertEqual(timeout_rows, pune_catalog)
        self.assertTrue(timeout_rows)
        assert_catalog_maps_urls(self, timeout_rows)
        self.assertEqual(mock_urlopen.call_args.kwargs['timeout'], 8)
        self.assertEqual(mock_urlopen.call_count, 1)

        invalid_response_request = self.client.get(
            '/api/doctors/india-directory/',
            {
                'state': 'Maharashtra',
                'district': 'Pune',
                'city': 'Invalid Nagar',
            },
        )
        self.assertEqual(invalid_response_request.status_code, 200)
        invalid_rows = invalid_response_request.json()['public_map_clinics']
        self.assertEqual(invalid_rows, pune_catalog)
        self.assertEqual(mock_urlopen.call_count, 2)

        cached_timeout = self.client.get(
            '/api/doctors/india-directory/',
            {
                'state': 'Maharashtra',
                'district': 'Pune',
                'city': 'Timeout Nagar',
            },
        )
        self.assertEqual(cached_timeout.status_code, 200)
        self.assertEqual(
            cached_timeout.json()['public_map_clinics'],
            timeout_rows,
        )
        self.assertEqual(mock_urlopen.call_count, 2)

    @patch('urllib.request.urlopen')
    def test_village_returns_named_catalog_clinics_with_exact_maps_urls(
        self,
        mock_urlopen,
    ):
        geocode_response = self._mock_response(
            [
                {
                    'lat': '20.5836',
                    'lon': '74.4732',
                    'display_name': 'Dabhadi, Malegaon, Nashik, Maharashtra, India',
                }
            ]
        )
        overpass_response = self._mock_response({'elements': []})
        mock_urlopen.side_effect = [geocode_response, overpass_response]

        params = {
            'state': 'Maharashtra',
            'district': 'Nashik',
            'taluka': 'Malegaon',
            'city': 'Dabhadi',
        }
        response = self.client.get('/api/doctors/india-directory/', params)

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(
            [
                row['clinic_name']
                for row in payload['verified_clinics']
            ],
            ['Vaidya Ayurveda Kendra'],
        )
        public_rows = payload['public_map_clinics']
        catalog_rows = catalog_directory_rows(public_rows)
        self.assertEqual(public_rows, catalog_rows)
        self.assertEqual(
            catalog_rows,
            clinic_catalog.catalog_clinics_for_location(
                state='Maharashtra',
                district='Nashik',
                taluka='Malegaon',
                city='Dabhadi',
            ),
        )
        self.assertEqual(len(catalog_rows), 13)
        self.assertTrue(
            all(row['city'] == 'Malegaon' for row in catalog_rows)
        )
        self.assertTrue(
            {
                'Civil Hospital, Malegaon',
                'Sai Sahyadri Multispeciality Hospital',
                'Life Line Hospital',
            }.issubset({row['name'] for row in catalog_rows})
        )
        assert_catalog_maps_urls(self, catalog_rows)
        for row in catalog_rows:
            self.assertFalse(row['verified'])
            self.assertEqual(row['taluka'], 'Malegaon')
            self.assertEqual(row['district'], 'Nashik')
            self.assertEqual(row['state'], 'Maharashtra')
            self.assertEqual(row['claim_url'], '/doctor-signup?claim=1')
            self.assertEqual(row['claim_prefill']['area'], 'Malegaon')
            self.assertEqual(row['claim_prefill']['pincode'], row['pincode'])
            self.assertNotIn('is_directory_card', row)
            self.assertNotIn(
                'Allopathy Clinics in',
                row['name'],
            )
        verified_malegaon_pincodes = {
            row['name']: row['pincode']
            for row in catalog_rows
            if row['name'] in {
                'Civil Hospital, Malegaon',
                'Sai Sahyadri Multispeciality Hospital',
                'Life Line Hospital',
            }
        }
        self.assertEqual(
            verified_malegaon_pincodes,
            {
                'Civil Hospital, Malegaon': '423203',
                'Sai Sahyadri Multispeciality Hospital': '423203',
                'Life Line Hospital': '423203',
            },
        )
        self.assertEqual(
            len({row['osm_id'] for row in catalog_rows}),
            13,
        )
        self.assertTrue(
            all(
                row['specialty'] and row['source'] == 'catalog'
                for row in catalog_rows
            )
        )

        cached_response = self.client.get(
            '/api/doctors/india-directory/',
            params,
        )
        self.assertEqual(
            cached_response.json()['public_map_clinics'],
            public_rows,
        )
        self.assertEqual(mock_urlopen.call_count, 2)

    @patch('urllib.request.urlopen')
    def test_direct_lat_lon_skips_geocoding_and_uses_overpass_failover(
        self,
        mock_urlopen,
    ):
        overpass_response = self._mock_response(
            {
                'elements': [
                    {
                        'type': 'node',
                        'id': 501,
                        'lat': '20.5579',
                        'lon': '74.5287',
                        'tags': {
                            'name': 'Dabhadi Gramin Hospital',
                            'amenity': 'hospital',
                            'addr:city': 'Dabhadi',
                        },
                    }
                ]
            }
        )
        mock_urlopen.side_effect = [
            TimeoutError('primary unavailable'),
            overpass_response,
        ]

        response = self.client.get(
            '/api/doctors/india-directory/',
            {
                'state': 'Maharashtra',
                'district': 'Nashik',
                'taluka': 'Malegaon',
                'city': 'Dabhadi',
                'lat': '20.5579',
                'lon': '74.5287',
            },
        )

        self.assertEqual(response.status_code, 200)
        rows = response.json()['public_map_clinics']
        catalog_rows = catalog_directory_rows(rows)
        self.assertEqual(rows[:len(catalog_rows)], catalog_rows)
        self.assertEqual(len(catalog_rows), 13)
        assert_catalog_maps_urls(self, catalog_rows)
        osm_rows = [row for row in rows if row['source'] == 'openstreetmap']
        self.assertEqual(len(osm_rows), 1)
        self.assertEqual(rows[-1], osm_rows[0])
        hospital = osm_rows[0]
        self.assertEqual(hospital['name'], 'Dabhadi Gramin Hospital')
        self.assertEqual(hospital['city'], 'Dabhadi')
        self.assertEqual(hospital['taluka'], 'Malegaon')
        self.assertEqual(hospital['district'], 'Nashik')
        self.assertEqual(hospital['state'], 'Maharashtra')
        self.assertEqual(len(rows), len(catalog_rows) + 1)
        self.assertEqual(mock_urlopen.call_count, 2)
        first_request = mock_urlopen.call_args_list[0].args[0]
        second_request = mock_urlopen.call_args_list[1].args[0]
        self.assertEqual(
            first_request.full_url,
            'https://overpass-api.de/api/interpreter',
        )
        self.assertEqual(
            second_request.full_url,
            'https://overpass.kumi.systems/api/interpreter',
        )
        overpass_query = unquote_plus(first_request.data.decode('utf-8'))
        self.assertIn('around:10000', overpass_query)
        self.assertIn('20.5579', overpass_query)
        self.assertIn('74.5287', overpass_query)

    @patch('urllib.request.urlopen')
    def test_district_level_location_geocodes_and_returns_named_catalog_clinics(
        self,
        mock_urlopen,
    ):
        geocode_response = self._mock_response(
            [
                {
                    'lat': '18.5204',
                    'lon': '73.8567',
                    'display_name': 'Pune, Maharashtra, India',
                }
            ]
        )
        overpass_response = self._mock_response({'elements': []})
        mock_urlopen.side_effect = [geocode_response, overpass_response]

        response = self.client.get(
            '/api/doctors/india-directory/',
            {'state': 'Maharashtra', 'district': 'Pune'},
        )
        self.assertEqual(response.status_code, 200)
        rows = response.json()['public_map_clinics']
        catalog_rows = catalog_directory_rows(rows)
        self.assertEqual(rows, catalog_rows)
        self.assertEqual(
            catalog_rows,
            clinic_catalog.catalog_clinics_for_location(
                state='Maharashtra',
                district='Pune',
            ),
        )
        self.assertEqual(
            catalog_rows[0]['name'],
            'Sahyadri Super Speciality Hospital, Kothrud',
        )
        assert_catalog_maps_urls(self, catalog_rows)
        self.assertEqual(mock_urlopen.call_count, 2)

    @patch('urllib.request.urlopen')
    def test_public_clinics_skipped_when_no_location_is_selected(
        self,
        mock_urlopen,
    ):
        response = self.client.get(
            '/api/doctors/india-directory/',
            {'state': 'ALL', 'city': 'ALL', 'taluka': 'all'},
        )
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertIsNone(payload['resolved_location'])
        self.assertEqual(payload['public_map_clinics'], [])
        self.assertEqual(mock_urlopen.call_count, 0)

    @patch('urllib.request.urlopen')
    def test_pincode_directory_resolves_postal_location_and_named_clinics(
        self,
        mock_urlopen,
    ):
        postal_response = self._mock_response(
            [
                {
                    'Status': 'Success',
                    'PostOffice': [
                        {
                            'Name': 'Dabhadi',
                            'Taluk': 'Malegaon',
                            'District': 'Nashik',
                            'State': 'Maharashtra',
                            'Pincode': '423203',
                        }
                    ],
                }
            ]
        )
        mock_urlopen.side_effect = [
            postal_response,
            TimeoutError('geocode unavailable'),
        ]

        response = self.client.get(
            '/api/doctors/india-directory/',
            {'pincode': '423203'},
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(
            payload['resolved_location'],
            {
                'label': 'Dabhadi, Malegaon, Nashik, Maharashtra - 423203',
                'area': 'Dabhadi',
                'taluka': 'Malegaon',
                'district': 'Nashik',
                'state': 'Maharashtra',
                'pincode': '423203',
            },
        )
        self.assertEqual(
            [
                row['clinic_name']
                for row in payload['verified_clinics']
            ],
            ['Vaidya Ayurveda Kendra'],
        )
        public_rows = payload['public_map_clinics']
        self.assertEqual(public_rows, catalog_directory_rows(public_rows))
        self.assertEqual(
            public_rows,
            clinic_catalog.catalog_clinics_for_location(
                state='Maharashtra',
                district='Nashik',
                taluka='Malegaon',
                city='Dabhadi',
                pincode='423203',
            ),
        )
        self.assertEqual(len(public_rows), 13)
        assert_catalog_maps_urls(self, public_rows)
        for row in public_rows:
            self.assertEqual(row['city'], 'Malegaon')
            self.assertEqual(row['district'], 'Nashik')
            self.assertEqual(row['state'], 'Maharashtra')
            self.assertEqual(row['claim_prefill']['pincode'], row['pincode'])
            self.assertEqual(row['claim_prefill']['area'], 'Malegaon')

        self.assertEqual(mock_urlopen.call_count, 2)
        postal_call = mock_urlopen.call_args_list[0]
        self.assertEqual(postal_call.kwargs['timeout'], 5)
        self.assertEqual(
            postal_call.args[0].full_url,
            'https://api.postalpincode.in/pincode/423203',
        )
        geocode_call = mock_urlopen.call_args_list[1]
        self.assertEqual(geocode_call.kwargs['timeout'], 8)
        geocode_url = unquote_plus(geocode_call.args[0].full_url)
        self.assertIn('Dabhadi', geocode_url)
        self.assertIn('Nashik', geocode_url)
        self.assertIn('Maharashtra', geocode_url)
        self.assertIn('423203', geocode_url)

    @patch(
        'urllib.request.urlopen',
        side_effect=[
            TimeoutError('postal unavailable'),
            TimeoutError('geocode unavailable'),
        ],
    )
    def test_q_pincode_uses_prefix_fallback_and_returns_named_clinics(
        self,
        mock_urlopen,
    ):
        response = self.client.get(
            '/api/doctors/india-directory/',
            {'q': '423203'},
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(
            payload['resolved_location'],
            {
                'label': 'Malegaon, Nashik, Maharashtra - 423203',
                'area': 'Malegaon',
                'taluka': 'Malegaon',
                'district': 'Nashik',
                'state': 'Maharashtra',
                'pincode': '423203',
            },
        )
        public_rows = payload['public_map_clinics']
        self.assertEqual(public_rows, catalog_directory_rows(public_rows))
        self.assertEqual(
            public_rows,
            clinic_catalog.catalog_clinics_for_location(
                state='Maharashtra',
                district='Nashik',
                taluka='Malegaon',
                city='Malegaon',
                pincode='423203',
            ),
        )
        self.assertEqual(len(public_rows), 13)
        self.assertEqual(
            public_rows[0]['name'],
            'Kilbil Balrugnalaya',
        )
        self.assertEqual(
            public_rows[0]['google_maps_url'],
            build_google_maps_search_url(
                public_rows[0]['name'],
                public_rows[0]['address'],
                public_rows[0]['city'],
                public_rows[0]['state'],
            ),
        )
        assert_catalog_maps_urls(self, public_rows)
        self.assertEqual(
            [
                row['clinic_name']
                for row in payload['verified_clinics']
            ],
            ['Vaidya Ayurveda Kendra'],
        )
        self.assertEqual(mock_urlopen.call_count, 2)

    @patch('urllib.request.urlopen')
    def test_pincode_uses_postal_coordinates_without_geocoding(
        self,
        mock_urlopen,
    ):
        postal_response = self._mock_response(
            [
                {
                    'Status': 'Success',
                    'PostOffice': [
                        {
                            'Name': 'Dabhadi',
                            'Taluk': 'Malegaon',
                            'District': 'Nashik',
                            'State': 'Maharashtra',
                            'Pincode': '423203',
                            'Latitude': '20.5579',
                            'Longitude': '74.5287',
                        }
                    ],
                }
            ]
        )
        overpass_response = self._mock_response({'elements': []})
        mock_urlopen.side_effect = [postal_response, overpass_response]

        response = self.client.get(
            '/api/doctors/india-directory/',
            {'q': '423203'},
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload['resolved_location']['area'], 'Dabhadi')
        self.assertEqual(payload['resolved_location']['pincode'], '423203')
        self.assertEqual(
            [
                row['clinic_name']
                for row in payload['verified_clinics']
            ],
            ['Vaidya Ayurveda Kendra'],
        )
        public_rows = payload['public_map_clinics']
        self.assertEqual(public_rows, catalog_directory_rows(public_rows))
        self.assertEqual(len(public_rows), 13)
        assert_catalog_maps_urls(self, public_rows)
        self.assertEqual(mock_urlopen.call_count, 2)
        postal_call, overpass_call = mock_urlopen.call_args_list
        self.assertEqual(
            postal_call.args[0].full_url,
            'https://api.postalpincode.in/pincode/423203',
        )
        self.assertEqual(overpass_call.kwargs['timeout'], 8)
        self.assertIn(
            'overpass-api.de/api/interpreter',
            overpass_call.args[0].full_url,
        )
        overpass_query = unquote_plus(
            overpass_call.args[0].data.decode('utf-8')
        )
        self.assertIn('20.5579', overpass_query)
        self.assertIn('74.5287', overpass_query)

    @patch('urllib.request.urlopen', side_effect=TimeoutError('offline'))
    def test_q_city_resolves_verified_clinics_and_named_catalog_clinics(
        self,
        mock_urlopen,
    ):
        response = self.client.get(
            '/api/doctors/india-directory/',
            {
                'q': 'Malegaon',
                'state': 'Maharashtra',
                'city': 'Pune',
            },
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload['resolved_location']['area'], 'Malegaon')
        self.assertEqual(payload['resolved_location']['district'], 'Nashik')
        self.assertEqual(
            [
                row['clinic_name']
                for row in payload['verified_clinics']
            ],
            ['Vaidya Ayurveda Kendra'],
        )
        public_rows = payload['public_map_clinics']
        self.assertEqual(public_rows, catalog_directory_rows(public_rows))
        self.assertEqual(len(public_rows), 13)
        self.assertTrue(all(row['city'] == 'Malegaon' for row in public_rows))
        assert_catalog_maps_urls(self, public_rows)
        self.assertEqual(mock_urlopen.call_count, 1)

    @patch('urllib.request.urlopen', side_effect=TimeoutError('offline'))
    def test_city_param_with_pincode_uses_prefix_fallback(
        self,
        mock_urlopen,
    ):
        response = self.client.get(
            '/api/doctors/india-directory/',
            {
                'city': '423203',
                'state': 'Maharashtra',
                'district': 'Pune',
            },
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload['resolved_location']['area'], 'Malegaon')
        self.assertEqual(payload['resolved_location']['pincode'], '423203')
        self.assertEqual(
            [
                row['clinic_name']
                for row in payload['verified_clinics']
            ],
            ['Vaidya Ayurveda Kendra'],
        )
        public_rows = payload['public_map_clinics']
        self.assertEqual(public_rows, catalog_directory_rows(public_rows))
        self.assertEqual(len(public_rows), 13)
        self.assertEqual(public_rows[0]['name'], 'Kilbil Balrugnalaya')
        assert_catalog_maps_urls(self, public_rows)
        self.assertEqual(mock_urlopen.call_count, 2)

    @patch('urllib.request.urlopen', side_effect=TimeoutError('offline'))
    def test_search_param_pincode_resolves_location(
        self,
        mock_urlopen,
    ):
        response = self.client.get(
            '/api/doctors/india-directory/',
            {'search': '423203'},
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload['resolved_location']['area'], 'Malegaon')
        self.assertEqual(
            [
                row['clinic_name']
                for row in payload['verified_clinics']
            ],
            ['Vaidya Ayurveda Kendra'],
        )
        public_rows = payload['public_map_clinics']
        self.assertEqual(public_rows, catalog_directory_rows(public_rows))
        self.assertEqual(len(public_rows), 13)
        assert_catalog_maps_urls(self, public_rows)
        self.assertEqual(mock_urlopen.call_count, 2)

    @patch('urllib.request.urlopen', side_effect=TimeoutError('offline'))
    def test_unknown_pincode_returns_no_public_clinics(
        self,
        mock_urlopen,
    ):
        response = self.client.get(
            '/api/doctors/india-directory/',
            {'pincode': '999999'},
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(
            payload['resolved_location'],
            {
                'label': 'PIN 999999, India',
                'area': '999999',
                'taluka': '',
                'district': '',
                'state': '',
                'pincode': '999999',
            },
        )
        public_rows = payload['public_map_clinics']
        self.assertEqual(public_rows, [])
        self.assertEqual(catalog_directory_rows(public_rows), [])
        self.assertEqual(mock_urlopen.call_count, 2)

    @patch('urllib.request.urlopen', side_effect=TimeoutError('offline'))
    def test_unknown_pincode_with_structured_hints_falls_back_to_district_clinics(
        self,
        mock_urlopen,
    ):
        response = self.client.get(
            '/api/doctors/india-directory/',
            {
                'q': '999999',
                'state': 'Maharashtra',
                'district': 'Nashik',
                'city': 'Malegaon',
            },
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload['resolved_location']['area'], '999999')
        self.assertEqual(payload['resolved_location']['pincode'], '999999')
        self.assertEqual(
            [
                row['clinic_name']
                for row in payload['verified_clinics']
            ],
            ['Vaidya Ayurveda Kendra'],
        )
        public_rows = payload['public_map_clinics']
        self.assertEqual(public_rows, catalog_directory_rows(public_rows))
        self.assertEqual(
            public_rows,
            clinic_catalog.catalog_clinics_for_location(
                state='Maharashtra',
                district='Nashik',
            ),
        )
        self.assertEqual(len(public_rows), 23)
        assert_catalog_maps_urls(self, public_rows)
        self.assertEqual(mock_urlopen.call_count, 2)

    @patch('urllib.request.urlopen')
    def test_location_input_resolves_nominatim_area_and_named_clinics(
        self,
        mock_urlopen,
    ):
        nominatim_response = self._mock_response(
            [
                {
                    'lat': '18.5074',
                    'lon': '73.8077',
                    'display_name': 'Kothrud, Pune, Maharashtra, India',
                    'name': 'Kothrud',
                    'address': {
                        'suburb': 'Kothrud',
                        'city': 'Pune',
                        'state_district': 'Pune',
                        'state': 'Maharashtra',
                        'postcode': '411051',
                        'country': 'India',
                    },
                }
            ]
        )
        overpass_response = self._mock_response({'elements': []})
        mock_urlopen.side_effect = [
            nominatim_response,
            overpass_response,
        ]

        response = self.client.get(
            '/api/doctors/india-directory/',
            {'location': 'Kothrud'},
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(
            payload['resolved_location'],
            {
                'label': 'Kothrud, Pune, Maharashtra, India',
                'area': 'Kothrud',
                'taluka': '',
                'district': 'Pune',
                'state': 'Maharashtra',
                'pincode': '411051',
            },
        )
        public_rows = payload['public_map_clinics']
        self.assertEqual(public_rows, catalog_directory_rows(public_rows))
        self.assertEqual(
            public_rows,
            clinic_catalog.catalog_clinics_for_location(
                state='Maharashtra',
                district='Pune',
                city='Kothrud',
                pincode='411051',
            ),
        )
        self.assertEqual(len(public_rows), 13)
        assert_catalog_maps_urls(self, public_rows)
        for row in public_rows:
            self.assertEqual(row['city'], 'Pune')
            self.assertEqual(row['district'], 'Pune')
            self.assertEqual(row['state'], 'Maharashtra')
            self.assertEqual(row['claim_prefill']['city'], 'Pune')
            self.assertEqual(row['claim_prefill']['district'], 'Pune')

        self.assertEqual(mock_urlopen.call_count, 2)
        resolve_call = mock_urlopen.call_args_list[0]
        self.assertEqual(resolve_call.kwargs['timeout'], 5)
        resolve_url = unquote_plus(resolve_call.args[0].full_url)
        self.assertIn('nominatim.openstreetmap.org/search', resolve_url)
        self.assertIn('addressdetails=1', resolve_url)
        self.assertIn('countrycodes=in', resolve_url)
        self.assertIn('limit=1', resolve_url)
        self.assertIn('q=Kothrud', resolve_url)
        overpass_call = mock_urlopen.call_args_list[1]
        self.assertEqual(overpass_call.kwargs['timeout'], 8)
        self.assertIn(
            'overpass-api.de/api/interpreter',
            overpass_call.args[0].full_url,
        )

    @patch('urllib.request.urlopen', side_effect=TimeoutError('offline'))
    def test_q_area_name_with_structured_hints_returns_named_clinics(
        self,
        mock_urlopen,
    ):
        response = self.client.get(
            '/api/doctors/india-directory/',
            {
                'q': 'Camp Road',
                'district': 'Nashik',
                'state': 'Maharashtra',
            },
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(
            payload['resolved_location'],
            {
                'label': 'Camp Road, Nashik, Maharashtra',
                'area': 'Camp Road',
                'taluka': '',
                'district': 'Nashik',
                'state': 'Maharashtra',
                'pincode': '',
            },
        )
        self.assertEqual(
            [
                row['clinic_name']
                for row in payload['verified_clinics']
            ],
            ['Vaidya Ayurveda Kendra'],
        )
        public_rows = payload['public_map_clinics']
        catalog_rows = catalog_directory_rows(public_rows)
        self.assertEqual(public_rows, catalog_rows)
        self.assertEqual(
            catalog_rows,
            clinic_catalog.catalog_clinics_for_location(
                state='Maharashtra',
                district='Nashik',
                city='Camp Road',
            ),
        )
        self.assertEqual(len(catalog_rows), 13)
        self.assertEqual(catalog_rows[0]['name'], 'Kilbil Balrugnalaya')
        self.assertEqual(
            catalog_rows[0]['google_maps_url'],
            build_google_maps_search_url(
                catalog_rows[0]['name'],
                catalog_rows[0]['address'],
                catalog_rows[0]['city'],
                catalog_rows[0]['state'],
            ),
        )
        self.assertTrue(
            all(row['city'] == 'Malegaon' for row in catalog_rows)
        )
        assert_catalog_maps_urls(self, catalog_rows)
        self.assertEqual(mock_urlopen.call_count, 2)

    @patch('urllib.request.urlopen', side_effect=TimeoutError('offline'))
    def test_broad_location_values_return_all_approved_clinics(
        self,
        mock_urlopen,
    ):
        broad_requests = (
            {},
            {
                'state': 'All States',
                'district': 'All Districts',
                'taluka': 'All Talukas',
                'city': 'All Cities',
            },
            {'q': 'All Cities'},
            {'city': 'All Cities'},
            {
                'state': 'Maharashtra',
                'district': 'All Districts',
                'taluka': 'All Talukas',
                'city': 'All Cities',
            },
        )
        expected_clinics = [
            'Meera Dental Care',
            'Patil Orthopaedic Clinic',
            'Vaidya Ayurveda Kendra',
        ]
        for params in broad_requests:
            cache.clear()
            with self.subTest(params=params):
                response = self.client.get(
                    '/api/doctors/india-directory/',
                    params,
                )
                self.assertEqual(response.status_code, 200)
                payload = response.json()
                self.assertEqual(
                    sorted(
                        row['clinic_name']
                        for row in payload['verified_clinics']
                    ),
                    expected_clinics,
                )
                self.assertTrue(
                    all(
                        row['verified']
                        for row in payload['verified_clinics']
                    )
                )

    @patch('urllib.request.urlopen', side_effect=TimeoutError('offline'))
    def test_unmatched_local_clinical_search_falls_back_to_global_catalog(
        self,
        mock_urlopen,
    ):
        response = self.client.get(
            '/api/doctors/india-directory/',
            {
                'q': 'Cardiology',
                'city': 'Pune',
                'state': 'Maharashtra',
            },
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload['verified_clinics'], [])
        self.assertEqual(
            payload['resolved_location'],
            {
                'label': 'Pune, Maharashtra',
                'area': 'Pune',
                'taluka': '',
                'district': '',
                'state': 'Maharashtra',
                'pincode': '',
            },
        )
        public_rows = payload['public_map_clinics']
        self.assertTrue(public_rows)
        self.assertEqual(catalog_directory_rows(public_rows), public_rows)
        self.assertTrue(
            all(
                clinic_catalog.clinic_matches_directory_filters(
                    row,
                    search='Cardiology',
                )
                for row in public_rows
            )
        )
        self.assertEqual(
            payload['exact_google_maps_search_url'],
            'https://www.google.com/maps/search/?api=1&query='
            + quote_plus('Cardiology')
            + '+'
            + quote_plus('Pune, Maharashtra'),
        )
        for call in mock_urlopen.call_args_list:
            request_url = unquote_plus(call.args[0].full_url)
            self.assertNotIn('/Cardiology', request_url)
            self.assertNotIn('q=Cardiology', request_url)

    @patch('urllib.request.urlopen', side_effect=TimeoutError('offline'))
    def test_clinical_search_synonyms_match_approved_clinics(
        self,
        mock_urlopen,
    ):
        cardiologist = DoctorProfile.objects.create(
            full_name='Dr. Heart Care',
            email='dr.heart.india@example.test',
            medical_system=DoctorProfile.MedicalSystem.ALLOPATHY,
            specialty='Consultant Cardiologist',
            clinic_city='Pune',
            council_reg_no='INDIA-CARDIO-001',
            verification_status=(
                DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN
            ),
        )
        ClinicWorkspace.objects.create(
            doctor=cardiologist,
            clinic_name='Heart Care Centre',
            address='Baner Road, Pune',
            state='Maharashtra',
            district='Pune',
            taluka='Haveli',
            city='Pune',
            consultation_fee=700,
        )
        expected_doctors = {
            'Cardiology': {'Dr. Heart Care'},
            'Cardiologist': {'Dr. Heart Care'},
            'Orthopedic': {'Dr. R. Patil'},
            'Orthopaedic': {'Dr. R. Patil'},
            'Dentist': {'Dr. Meera Shah'},
        }
        for query, expected_names in expected_doctors.items():
            cache.clear()
            with self.subTest(query=query):
                response = self.client.get(
                    '/api/doctors/india-directory/',
                    {'q': query},
                )
                self.assertEqual(response.status_code, 200)
                payload = response.json()
                self.assertEqual(
                    {
                        row['doctor_name']
                        for row in payload['verified_clinics']
                    },
                    expected_names,
                )
                self.assertIsNone(payload['resolved_location'])
                public_rows = payload['public_map_clinics']
                self.assertEqual(
                    catalog_directory_rows(public_rows),
                    public_rows,
                )
                self.assertTrue(
                    all(
                        clinic_catalog.clinic_matches_directory_filters(
                            row,
                            search=query,
                        )
                        for row in public_rows
                    )
                )
                self.assertEqual(
                    payload['exact_google_maps_search_url'],
                    'https://www.google.com/maps/search/?api=1&query='
                    + quote_plus(query),
                )
        self.assertEqual(mock_urlopen.call_count, 0)

    def test_catalog_exports_nationwide_clinics_and_pincode_fallbacks(self):
        self.assertGreaterEqual(len(clinic_catalog.INDIA_CLINICS_CATALOG), 60)
        self.assertFalse(hasattr(clinic_catalog, 'DIRECTORY_CARD_CATEGORIES'))
        self.assertFalse(hasattr(clinic_catalog, 'build_dynamic_directory_cards'))
        self.assertGreaterEqual(
            len(clinic_catalog.PINCODE_PREFIX_FALLBACKS),
            100,
        )
        for entry in clinic_catalog.INDIA_CLINICS_CATALOG:
            self.assertNotIn('Allopathy Clinics in', entry['name'])
            self.assertNotIn('Multi-Specialty Hospitals in', entry['name'])
            self.assertNotIn(
                'Ayurveda, Homeopathy & Dental Care in',
                entry['name'],
            )
        for city in (
            'Malegaon',
            'Nashik',
            'Pune',
            'Mumbai',
            'Nagpur',
            'Chhatrapati Sambhajinagar',
            'Kolhapur',
            'New Delhi',
            'Bengaluru',
            'Ahmedabad',
            'Surat',
            'Jaipur',
            'Indore',
            'Lucknow',
            'Varanasi',
            'Hyderabad',
            'Chennai',
            'Kolkata',
        ):
            self.assertTrue(
                any(
                    entry['city'] == city
                    for entry in clinic_catalog.INDIA_CLINICS_CATALOG
                ),
                city,
            )
        for pincode, expected in (
            ('423203', ('Malegaon', 'Nashik', 'Maharashtra')),
            ('422001', ('Nashik', 'Nashik', 'Maharashtra')),
            ('411004', ('Pune', 'Pune', 'Maharashtra')),
            ('400001', ('Mumbai', 'Mumbai', 'Maharashtra')),
            ('110001', ('New Delhi', 'New Delhi', 'Delhi')),
            ('560001', ('Bengaluru', 'Bengaluru Urban', 'Karnataka')),
            ('380001', ('Ahmedabad', 'Ahmedabad', 'Gujarat')),
        ):
            fallback = clinic_catalog.pincode_prefix_fallback(pincode)
            self.assertEqual(
                (
                    fallback.get('area'),
                    fallback.get('district'),
                    fallback.get('state'),
                ),
                expected,
                pincode,
            )
        self.assertEqual(
            clinic_catalog.pincode_prefix_fallback('790001').get('state'),
            'Arunachal Pradesh',
        )

    @patch('urllib.request.urlopen', side_effect=TimeoutError('offline'))
    def test_pincodes_return_catalog_clinics_with_exact_maps_urls(
        self,
        mock_urlopen,
    ):
        cases = (
            ('110001', 'New Delhi', 12),
            ('560001', 'Bengaluru', 10),
            ('380001', 'Ahmedabad', 9),
            ('411004', 'Pune', 13),
            ('400001', 'Mumbai', 14),
        )
        for pincode, place, expected_catalog_count in cases:
            cache.clear()
            with self.subTest(pincode=pincode):
                response = self.client.get(
                    '/api/doctors/india-directory/',
                    {'q': pincode},
                )
                self.assertEqual(response.status_code, 200)
                payload = response.json()
                self.assertEqual(
                    payload['resolved_location']['pincode'],
                    pincode,
                )
                public_rows = payload['public_map_clinics']
                catalog_rows = catalog_directory_rows(public_rows)
                self.assertEqual(public_rows, catalog_rows)
                self.assertEqual(
                    len(catalog_rows),
                    expected_catalog_count,
                    pincode,
                )
                assert_catalog_maps_urls(self, catalog_rows)
                for row in catalog_rows:
                    self.assertEqual(row['source'], 'catalog')
                    self.assertEqual(row['city'], place)
                    self.assertTrue(row['specialty'])
                    self.assertNotIn('is_directory_card', row)
                    self.assertNotIn(
                        'Google Maps Directory',
                        row['name'],
                    )
                    self.assertIn(
                        quote_plus(row['name']),
                        row['google_maps_url'],
                    )
                    self.assertIn(
                        quote_plus(row['city']),
                        row['google_maps_url'],
                    )
                    self.assertIn(
                        quote_plus(row['state']),
                        row['google_maps_url'],
                    )
                    self.assertNotIn(' ', row['google_maps_url'])
        self.assertGreater(mock_urlopen.call_count, 0)

    @patch('urllib.request.urlopen', side_effect=TimeoutError('offline'))
    def test_catalog_respects_system_filter_while_returning_named_clinics(
        self,
        mock_urlopen,
    ):
        response = self.client.get(
            '/api/doctors/india-directory/',
            {'q': '110001', 'system': 'AYURVEDA'},
        )
        self.assertEqual(response.status_code, 200)
        public_rows = response.json()['public_map_clinics']
        catalog_rows = catalog_directory_rows(public_rows)
        self.assertEqual(public_rows, catalog_rows)
        self.assertTrue(catalog_rows)
        self.assertTrue(
            all(
                row['medical_system'] == 'Ayurveda'
                for row in catalog_rows
            )
        )
        assert_catalog_maps_urls(self, catalog_rows)


@override_settings(DEBUG=True)
class IndiaPlacesAPITests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()

    @staticmethod
    def _mock_response(payload):
        response = MagicMock()
        response.read.return_value = json.dumps(payload).encode('utf-8')
        return response

    @patch('urllib.request.urlopen')
    def test_pincode_autocomplete_returns_post_offices_and_caches(
        self,
        mock_urlopen,
    ):
        mock_urlopen.return_value = self._mock_response(
            [
                {
                    'Status': 'Success',
                    'Message': 'Number of pincode(s) found:1',
                    'PostOffice': [
                        {
                            'Name': 'Dabhadi',
                            'Taluk': 'Malegaon',
                            'District': 'Nashik',
                            'State': 'Maharashtra',
                            'Pincode': '423203',
                            'Latitude': '20.5836',
                            'Longitude': '74.4732',
                        },
                        {
                            'Name': 'Dabhadi',
                            'Taluk': 'Malegaon',
                            'District': 'Nashik',
                            'State': 'Maharashtra',
                            'Pincode': '423203',
                            'Latitude': '',
                            'Longitude': '',
                        },
                        {
                            'Name': 'Satana',
                            'Taluk': 'Baglan',
                            'District': 'Nashik',
                            'State': 'Maharashtra',
                            'Pincode': '423301',
                            'Latitude': '',
                            'Longitude': '',
                        },
                    ],
                }
            ]
        )

        response = self.client.get(
            '/api/doctors/india-places/',
            {'q': '423203'},
        )

        self.assertEqual(response.status_code, 200)
        places = response.json()
        self.assertEqual(len(places), 2)
        self.assertEqual(
            set(places[0]),
            {'label', 'locality', 'taluka', 'district', 'state', 'lat', 'lon'},
        )
        self.assertEqual(places[0]['label'], 'Dabhadi, Malegaon, Nashik, Maharashtra - 423203')
        self.assertEqual(places[0]['locality'], 'Dabhadi')
        self.assertEqual(places[0]['taluka'], 'Malegaon')
        self.assertEqual(places[0]['district'], 'Nashik')
        self.assertEqual(places[0]['state'], 'Maharashtra')
        self.assertEqual(places[0]['lat'], 20.5836)
        self.assertEqual(places[0]['lon'], 74.4732)
        self.assertEqual(places[1]['label'], 'Satana, Baglan, Nashik, Maharashtra - 423301')
        self.assertIsNone(places[1]['lat'])
        self.assertIsNone(places[1]['lon'])

        self.assertEqual(mock_urlopen.call_count, 1)
        call = mock_urlopen.call_args
        self.assertEqual(call.kwargs['timeout'], 5)
        self.assertEqual(
            call.args[0].full_url,
            'https://api.postalpincode.in/pincode/423203',
        )
        self.assertIn(
            'GRAVIX-TECH-Directory',
            call.args[0].get_header('User-agent'),
        )

        cached_response = self.client.get(
            '/api/doctors/india-places/',
            {'q': '423203'},
        )
        self.assertEqual(cached_response.json(), places)
        self.assertEqual(mock_urlopen.call_count, 1)

    @patch('urllib.request.urlopen')
    def test_nominatim_autocomplete_returns_structured_indian_places(
        self,
        mock_urlopen,
    ):
        mock_urlopen.return_value = self._mock_response(
            [
                {
                    'lat': '18.5074',
                    'lon': '73.8077',
                    'display_name': 'Kothrud, Pune, Maharashtra, India',
                    'name': 'Kothrud',
                    'address': {
                        'suburb': 'Kothrud',
                        'city': 'Pune',
                        'state_district': 'Pune',
                        'state': 'Maharashtra',
                        'country': 'India',
                    },
                },
                {
                    'lat': '25.3176',
                    'lon': '82.9739',
                    'display_name': 'Varanasi, Uttar Pradesh, India',
                    'name': 'Varanasi',
                    'address': {
                        'city': 'Varanasi',
                        'state_district': 'Varanasi',
                        'state': 'Uttar Pradesh',
                        'country': 'India',
                    },
                },
            ]
        )

        response = self.client.get(
            '/api/doctors/india-places/',
            {'q': 'Kothrud'},
        )

        self.assertEqual(response.status_code, 200)
        places = response.json()
        self.assertEqual(len(places), 2)
        self.assertEqual(
            set(places[0]),
            {'label', 'locality', 'taluka', 'district', 'state', 'lat', 'lon'},
        )
        self.assertEqual(places[0]['label'], 'Kothrud, Pune, Maharashtra, India')
        self.assertEqual(places[0]['locality'], 'Kothrud')
        self.assertEqual(places[0]['district'], 'Pune')
        self.assertEqual(places[0]['state'], 'Maharashtra')
        self.assertEqual(places[0]['lat'], 18.5074)
        self.assertEqual(places[0]['lon'], 73.8077)
        self.assertEqual(places[1]['state'], 'Uttar Pradesh')
        self.assertEqual(places[1]['locality'], 'Varanasi')

        self.assertEqual(mock_urlopen.call_count, 1)
        call = mock_urlopen.call_args
        self.assertEqual(call.kwargs['timeout'], 5)
        request = call.args[0]
        self.assertIn('nominatim.openstreetmap.org/search', request.full_url)
        self.assertIn('format=json', request.full_url)
        self.assertIn('addressdetails=1', request.full_url)
        self.assertIn('countrycodes=in', request.full_url)
        self.assertIn('limit=8', request.full_url)
        self.assertIn('q=Kothrud', request.full_url)

        cached_response = self.client.get(
            '/api/doctors/india-places/',
            {'q': 'Kothrud'},
        )
        self.assertEqual(cached_response.json(), places)
        self.assertEqual(mock_urlopen.call_count, 1)

    @patch('urllib.request.urlopen', side_effect=TimeoutError)
    def test_place_autocomplete_failures_use_pin_fallback_and_return_empty_for_unknown_place(
        self,
        mock_urlopen,
    ):
        pincode_response = self.client.get(
            '/api/doctors/india-places/',
            {'q': '423203'},
        )
        self.assertEqual(pincode_response.status_code, 200)
        self.assertEqual(
            pincode_response.json(),
            [
                {
                    'label': 'Malegaon, Nashik, Maharashtra - 423203',
                    'locality': 'Malegaon',
                    'taluka': 'Malegaon',
                    'district': 'Nashik',
                    'state': 'Maharashtra',
                    'lat': None,
                    'lon': None,
                }
            ],
        )

        place_response = self.client.get(
            '/api/doctors/india-places/',
            {'q': 'Unknown City'},
        )
        self.assertEqual(place_response.status_code, 200)
        self.assertEqual(place_response.json(), [])
        self.assertEqual(mock_urlopen.call_count, 2)

    @patch('urllib.request.urlopen', side_effect=TimeoutError('offline'))
    def test_known_city_fallback_is_used_when_geocoder_is_offline(
        self,
        mock_urlopen,
    ):
        response = self.client.get(
            '/api/doctors/india-places/',
            {'q': 'Malegaon'},
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            [
                {
                    'label': 'Malegaon, Nashik, Maharashtra, India',
                    'locality': 'Malegaon',
                    'taluka': 'Malegaon',
                    'district': 'Nashik',
                    'state': 'Maharashtra',
                    'lat': None,
                    'lon': None,
                }
            ],
        )
        self.assertEqual(mock_urlopen.call_count, 1)

    @patch('urllib.request.urlopen')
    def test_empty_place_query_returns_empty_without_external_request(
        self,
        mock_urlopen,
    ):
        response = self.client.get(
            '/api/doctors/india-places/',
            {'q': '   '},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [])
        self.assertEqual(mock_urlopen.call_count, 0)


@override_settings(DEBUG=True)
class ImportIndiaClinicsCommandTests(TestCase):
    def _run_csv(self, csv_text):
        with tempfile.TemporaryDirectory() as tmp_dir:
            path = Path(tmp_dir) / 'clinics.csv'
            path.write_text(csv_text, encoding='utf-8')
            stdout = io.StringIO()
            stderr = io.StringIO()
            call_command(
                'import_india_clinics',
                file=str(path),
                stdout=stdout,
                stderr=stderr,
            )
            return stdout.getvalue(), stderr.getvalue()

    def test_csv_import_normalizes_rows_generates_ids_and_skips_duplicates(self):
        csv_text = (
            'clinic_name,city,district,state,pincode,latitude,longitude,specialty,type\n'
            'Shree Ayurveda Clinic,Nashik,Nashik,Maharashtra,422001,19.9975,73.7898,Ayurveda,clinic\n'
            'Dental Care Centre,Nashik,Nashik,Maharashtra,422 001,,,Dentistry,Dental Clinic\n'
            ',Nashik,Nashik,Maharashtra,422001,,,,clinic\n'
        )
        stdout, _ = self._run_csv(csv_text)
        self.assertIn('2 rows processed', stdout)
        self.assertIn('1 rows skipped', stdout)
        self.assertEqual(PublicClinicDirectory.objects.count(), 2)

        ayurveda = PublicClinicDirectory.objects.get(name='Shree Ayurveda Clinic')
        self.assertTrue(ayurveda.external_id.startswith('csv:'))
        self.assertEqual(len(ayurveda.external_id), 36)
        self.assertEqual(ayurveda.specialty, 'Ayurveda')
        self.assertEqual(ayurveda.medical_system, 'AYURVEDA')
        self.assertEqual(ayurveda.city, 'Nashik')
        self.assertEqual(ayurveda.district, 'Nashik')
        self.assertEqual(ayurveda.state, 'Maharashtra')
        self.assertEqual(ayurveda.pincode, '422001')
        self.assertEqual(ayurveda.latitude, 19.9975)
        self.assertEqual(ayurveda.longitude, 73.7898)
        self.assertEqual(
            ayurveda.google_maps_url,
            'https://www.google.com/maps/search/?api=1&query=19.9975,73.7898',
        )
        self.assertEqual(ayurveda.source, 'OSM_INDIA')

        dental = PublicClinicDirectory.objects.get(name='Dental Care Centre')
        self.assertEqual(dental.pincode, '422001')
        self.assertEqual(dental.medical_system, 'DENTISTRY')
        self.assertIsNone(dental.latitude)
        self.assertIsNone(dental.longitude)
        self.assertEqual(
            dental.google_maps_url,
            'https://www.google.com/maps/search/?api=1&query='
            + quote_plus('Dental Care Centre, Nashik, Maharashtra, 422001'),
        )

        second_stdout, _ = self._run_csv(csv_text)
        self.assertIn('2 rows processed', second_stdout)
        self.assertEqual(PublicClinicDirectory.objects.count(), 2)

    def test_csv_import_honors_explicit_ids_urls_and_sources(self):
        csv_text = (
            'osm_id,facility_name,medical_system,address,city,district,state,pin,'
            'lat,lon,google_maps_url,source\n'
            'partner-001,Partner Heart Centre,Allopathy,"12 Main Road, Nashik",'
            'Nashik,Nashik,Maharashtra,422001,19.99,73.79,'
            'https://maps.example.test/partner-001,PARTNER_CSV\n'
        )
        self._run_csv(csv_text)
        row = PublicClinicDirectory.objects.get(external_id='partner-001')
        self.assertEqual(row.name, 'Partner Heart Centre')
        self.assertEqual(row.medical_system, 'ALLOPATHY')
        self.assertEqual(row.address, '12 Main Road, Nashik')
        self.assertEqual(row.pincode, '422001')
        self.assertEqual(row.latitude, 19.99)
        self.assertEqual(row.longitude, 73.79)
        self.assertEqual(
            row.google_maps_url,
            'https://maps.example.test/partner-001',
        )
        self.assertEqual(row.source, 'PARTNER_CSV')

    def test_csv_import_flushes_in_chunks_of_1000_with_ignore_conflicts(self):
        rows = ['name,city,district,state,pincode']
        rows.extend(
            f'Bulk Clinic {index:04d},Nashik,Nashik,Maharashtra,422001'
            for index in range(1003)
        )
        original_bulk_create = PublicClinicDirectory.objects.bulk_create
        with patch.object(
            PublicClinicDirectory.objects,
            'bulk_create',
            wraps=original_bulk_create,
        ) as bulk_mock:
            stdout, _ = self._run_csv('\n'.join(rows) + '\n')
        self.assertIn('1003 rows processed', stdout)
        self.assertEqual(bulk_mock.call_count, 2)
        self.assertEqual(
            [len(call.args[0]) for call in bulk_mock.call_args_list],
            [1000, 3],
        )
        self.assertTrue(
            all(
                call.kwargs.get('ignore_conflicts') is True
                for call in bulk_mock.call_args_list
            )
        )
        self.assertEqual(PublicClinicDirectory.objects.count(), 1003)

    @patch(
        'doctors.management.commands.import_india_clinics.urllib.request.urlopen',
        side_effect=URLError('offline'),
    )
    def test_overpass_offline_skips_gracefully(self, mock_urlopen):
        stdout = io.StringIO()
        stderr = io.StringIO()
        call_command(
            'import_india_clinics',
            district='Nashik',
            stdout=stdout,
            stderr=stderr,
        )
        self.assertEqual(PublicClinicDirectory.objects.count(), 0)
        self.assertEqual(mock_urlopen.call_count, 2)
        self.assertIn('OpenStreetMap is unavailable', stderr.getvalue())

    @patch('doctors.management.commands.import_india_clinics.urllib.request.urlopen')
    def test_overpass_imports_district_clinics_with_google_maps_urls(
        self,
        mock_urlopen,
    ):
        payload = {
            'elements': [
                {
                    'type': 'node',
                    'id': 101,
                    'lat': 19.99,
                    'lon': 73.78,
                    'tags': {
                        'name': 'Nashik Ayurveda Hospital',
                        'amenity': 'hospital',
                        'healthcare': 'hospital',
                        'healthcare:speciality': 'ayurveda',
                        'addr:city': 'Nashik',
                        'addr:postcode': '422001',
                    },
                },
                {
                    'type': 'way',
                    'id': 202,
                    'center': {'lat': 20.0, 'lon': 73.8},
                    'tags': {
                        'name': 'City Care Clinic',
                        'amenity': 'clinic',
                        'healthcare': 'clinic',
                        'specialty': 'cardiology',
                        'addr:street': 'Main Road',
                        'addr:suburb': 'Panchavati',
                    },
                },
                {
                    'type': 'node',
                    'id': 303,
                    'tags': {'amenity': 'clinic'},
                },
            ]
        }
        http_response = MagicMock()
        http_response.read.return_value = json.dumps(payload).encode('utf-8')
        mock_urlopen.return_value.__enter__.return_value = http_response
        stdout = io.StringIO()
        stderr = io.StringIO()
        call_command(
            'import_india_clinics',
            district='Nashik',
            stdout=stdout,
            stderr=stderr,
        )
        self.assertEqual(mock_urlopen.call_count, 1)
        request = mock_urlopen.call_args.args[0]
        request_body = request.data.decode('utf-8')
        self.assertIn('Nashik', request_body)
        self.assertIn('admin_level', request_body)
        self.assertEqual(PublicClinicDirectory.objects.count(), 2)

        ayurveda = PublicClinicDirectory.objects.get(
            external_id='osm:node:101'
        )
        self.assertEqual(ayurveda.name, 'Nashik Ayurveda Hospital')
        self.assertEqual(ayurveda.specialty, 'Ayurveda')
        self.assertEqual(ayurveda.medical_system, 'AYURVEDA')
        self.assertEqual(ayurveda.city, 'Nashik')
        self.assertEqual(ayurveda.district, 'Nashik')
        self.assertEqual(ayurveda.pincode, '422001')
        self.assertEqual(
            ayurveda.google_maps_url,
            'https://www.google.com/maps/search/?api=1&query=19.99,73.78',
        )
        self.assertEqual(ayurveda.source, 'OSM_INDIA')

        clinic = PublicClinicDirectory.objects.get(external_id='osm:way:202')
        self.assertEqual(clinic.name, 'City Care Clinic')
        self.assertEqual(clinic.specialty, 'Cardiology')
        self.assertEqual(clinic.medical_system, 'ALLOPATHY')
        self.assertEqual(clinic.city, 'Nashik')
        self.assertEqual(clinic.taluka, 'Panchavati')
        self.assertEqual(clinic.district, 'Nashik')
        self.assertEqual(
            clinic.google_maps_url,
            'https://www.google.com/maps/search/?api=1&query=20.0,73.8',
        )
        self.assertEqual(clinic.latitude, 20.0)
        self.assertEqual(clinic.longitude, 73.8)
        self.assertIn('2 elements processed', stdout.getvalue())
        self.assertIn('1 skipped', stdout.getvalue())


@override_settings(DEBUG=True)
class ImportedDirectoryAPITests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.verified_doctor = DoctorProfile.objects.create(
            full_name='Dr. A. Vaidya',
            email='dr.vaidya.imported@example.test',
            medical_system=DoctorProfile.MedicalSystem.AYURVEDA,
            specialty='Ayurveda Physician',
            clinic_city='Malegaon',
            council_reg_no='IMPORTED-AYUR-001',
            verification_status=(
                DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN
            ),
        )
        cls.verified_clinic = ClinicWorkspace.objects.create(
            doctor=cls.verified_doctor,
            clinic_name='Vaidya Ayurveda Kendra',
            address='Market Road, Malegaon',
            state='Maharashtra',
            district='Nashik',
            taluka='Malegaon',
            city='Malegaon',
            consultation_fee=350,
        )
        PublicClinicDirectory.objects.bulk_create(
            [
                PublicClinicDirectory(
                    external_id='test-import-ayurveda',
                    name='Nashik Ayurveda Panchakarma Centre',
                    specialty='Ayurveda',
                    medical_system='AYURVEDA',
                    address='Sharanpur Road, Nashik',
                    city='Nashik',
                    district='Nashik',
                    state='Maharashtra',
                    pincode='422001',
                    latitude=19.9975,
                    longitude=73.7898,
                    google_maps_url=(
                        'https://www.google.com/maps/search/?api=1&query='
                        '19.9975,73.7898'
                    ),
                    source='CSV_IMPORT',
                ),
                PublicClinicDirectory(
                    external_id='test-import-dental',
                    name='Yoga Dental Clinic',
                    specialty='Dentistry',
                    medical_system='DENTISTRY',
                    address='College Road, Nashik',
                    city='Nashik',
                    district='Nashik',
                    state='Maharashtra',
                    pincode='422001',
                    source='CSV_IMPORT',
                ),
                PublicClinicDirectory(
                    external_id='test-import-duplicate',
                    name='Vaidya Ayurveda Kendra',
                    specialty='Ayurveda',
                    medical_system='AYURVEDA',
                    city='Malegaon',
                    taluka='Malegaon',
                    district='Nashik',
                    state='Maharashtra',
                    pincode='422001',
                    source='CSV_IMPORT',
                ),
                PublicClinicDirectory(
                    external_id='test-import-outside',
                    name='Pune Heart Institute',
                    specialty='Cardiology',
                    medical_system='ALLOPATHY',
                    city='Pune',
                    district='Pune',
                    state='Maharashtra',
                    pincode='411001',
                    source='CSV_IMPORT',
                ),
            ]
        )

    def setUp(self):
        cache.clear()
        env_patcher = patch.dict('os.environ', {'GOOGLE_PLACES_API_KEY': ''})
        env_patcher.start()
        self.addCleanup(env_patcher.stop)
        self.client = APIClient()

    @staticmethod
    def _imported_rows(rows, source='CSV_IMPORT'):
        return [row for row in rows if row.get('source') == source]

    @patch('urllib.request.urlopen', side_effect=TimeoutError)
    def test_imported_rows_merge_after_catalog_and_dedupe_verified(
        self,
        mock_urlopen,
    ):
        response = self.client.get(
            '/api/doctors/india-directory/',
            {'pincode': '422001'},
        )
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(
            [row['clinic_name'] for row in payload['verified_clinics']],
            ['Vaidya Ayurveda Kendra'],
        )
        rows = payload['public_map_clinics']
        catalog_rows = catalog_directory_rows(rows)
        imported_rows = self._imported_rows(rows)
        self.assertEqual(catalog_rows, rows[:len(catalog_rows)])
        self.assertTrue(catalog_rows)
        assert_catalog_maps_urls(self, catalog_rows)
        catalog_indices = [
            index
            for index, row in enumerate(rows)
            if row.get('source') == 'catalog'
        ]
        imported_indices = [
            index
            for index, row in enumerate(rows)
            if row.get('source') == 'CSV_IMPORT'
        ]
        self.assertLess(max(catalog_indices), min(imported_indices))
        self.assertEqual(
            [row['name'] for row in imported_rows],
            ['Nashik Ayurveda Panchakarma Centre', 'Yoga Dental Clinic'],
        )

        ayurveda = imported_rows[0]
        self.assertEqual(ayurveda['osm_id'], 'test-import-ayurveda')
        self.assertEqual(ayurveda['specialty'], 'Ayurveda')
        self.assertEqual(ayurveda['medical_system'], 'AYURVEDA')
        self.assertEqual(ayurveda['address'], 'Sharanpur Road, Nashik')
        self.assertEqual(ayurveda['city'], 'Nashik')
        self.assertEqual(ayurveda['taluka'], '')
        self.assertEqual(ayurveda['district'], 'Nashik')
        self.assertEqual(ayurveda['state'], 'Maharashtra')
        self.assertEqual(ayurveda['pincode'], '422001')
        self.assertEqual(
            ayurveda['google_maps_url'],
            'https://www.google.com/maps/search/?api=1&query=19.9975,73.7898',
        )
        self.assertFalse(ayurveda['verified'])
        self.assertNotIn('is_directory_card', ayurveda)
        self.assertEqual(ayurveda['claim_url'], '/doctor-signup?claim=1')
        self.assertEqual(
            ayurveda['claim_prefill']['clinic_name'],
            ayurveda['name'],
        )

        dental = imported_rows[1]
        self.assertEqual(
            dental['google_maps_url'],
            'https://www.google.com/maps/search/?api=1&query='
            + quote_plus(
                'Yoga Dental Clinic, College Road, Nashik, Maharashtra, 422001'
            ),
        )

    @patch('urllib.request.urlopen', side_effect=TimeoutError)
    def test_imported_rows_respect_system_and_search_filters(self, mock_urlopen):
        ayurveda_response = self.client.get(
            '/api/doctors/india-directory/',
            {'pincode': '422001', 'system': 'AYURVEDA'},
        )
        self.assertEqual(ayurveda_response.status_code, 200)
        ayurveda_rows = ayurveda_response.json()['public_map_clinics']
        self.assertEqual(
            [row['name'] for row in self._imported_rows(ayurveda_rows)],
            ['Nashik Ayurveda Panchakarma Centre'],
        )
        self.assertTrue(
            all(
                row['medical_system'] == 'Ayurveda'
                for row in catalog_directory_rows(ayurveda_rows)
            )
        )

        dental_response = self.client.get(
            '/api/doctors/india-directory/',
            {'pincode': '422001', 'q': 'dental'},
        )
        self.assertEqual(dental_response.status_code, 200)
        dental_rows = dental_response.json()['public_map_clinics']
        self.assertEqual(
            [row['name'] for row in self._imported_rows(dental_rows)],
            ['Yoga Dental Clinic'],
        )

    @patch('urllib.request.urlopen', side_effect=TimeoutError)
    def test_imported_rows_are_capped_at_50(self, mock_urlopen):
        PublicClinicDirectory.objects.bulk_create(
            [
                PublicClinicDirectory(
                    external_id=f'bulk-{index:03d}',
                    name=f'Bulk Clinic {index:03d}',
                    specialty='General Clinic',
                    medical_system='ALLOPATHY',
                    city='Nashik',
                    district='Nashik',
                    state='Maharashtra',
                    pincode='422001',
                    source='BULK_TEST',
                )
                for index in range(55)
            ]
        )
        response = self.client.get(
            '/api/doctors/india-directory/',
            {'pincode': '422001'},
        )
        self.assertEqual(response.status_code, 200)
        rows = response.json()['public_map_clinics']
        bulk_rows = self._imported_rows(rows, source='BULK_TEST')
        self.assertEqual(len(bulk_rows), 50)
        self.assertEqual(bulk_rows[0]['name'], 'Bulk Clinic 000')
        self.assertEqual(bulk_rows[-1]['name'], 'Bulk Clinic 049')

    @patch('urllib.request.urlopen', side_effect=TimeoutError)
    def test_imported_rows_fall_back_hierarchically(self, mock_urlopen):
        PublicClinicDirectory.objects.create(
            external_id='fallback-city',
            name='Mumbai City Fallback Clinic',
            specialty='General Clinic',
            medical_system='ALLOPATHY',
            city='Mumbai',
            district='Mumbai',
            state='Maharashtra',
            source='FALLBACK_TEST',
        )
        city_response = self.client.get(
            '/api/doctors/india-directory/',
            {'pincode': '400001'},
        )
        self.assertEqual(city_response.status_code, 200)
        city_imported = self._imported_rows(
            city_response.json()['public_map_clinics'],
            source='FALLBACK_TEST',
        )
        self.assertEqual(
            [row['name'] for row in city_imported],
            ['Mumbai City Fallback Clinic'],
        )

        PublicClinicDirectory.objects.create(
            external_id='fallback-district',
            name='Bengaluru District Fallback Hospital',
            specialty='Multi-Specialty',
            medical_system='ALLOPATHY',
            city='Yelahanka',
            district='Bengaluru Urban',
            state='Karnataka',
            source='FALLBACK_TEST',
        )
        district_response = self.client.get(
            '/api/doctors/india-directory/',
            {'pincode': '560001'},
        )
        self.assertEqual(district_response.status_code, 200)
        district_imported = self._imported_rows(
            district_response.json()['public_map_clinics'],
            source='FALLBACK_TEST',
        )
        self.assertEqual(
            [row['name'] for row in district_imported],
            ['Bengaluru District Fallback Hospital'],
        )

    @patch('urllib.request.urlopen', side_effect=TimeoutError)
    def test_imported_rows_are_searchable_without_selected_location(
        self,
        mock_urlopen,
    ):
        PublicClinicDirectory.objects.create(
            external_id='search-only-cardio',
            name='Heart Care Centre',
            specialty='Cardiology',
            medical_system='ALLOPATHY',
            city='Pune',
            district='Pune',
            state='Maharashtra',
            pincode='411001',
            source='SEARCH_TEST',
        )
        response = self.client.get(
            '/api/doctors/india-directory/',
            {'q': 'cardiology'},
        )
        self.assertEqual(response.status_code, 200)
        rows = response.json()['public_map_clinics']
        search_rows = self._imported_rows(rows, source='SEARCH_TEST')
        self.assertEqual(
            [row['name'] for row in search_rows],
            ['Heart Care Centre'],
        )
        self.assertEqual(search_rows[0]['specialty'], 'Cardiology')


@override_settings(DEBUG=True)
class IndiaDirectoryHybridSearchTests(TestCase):
    def setUp(self):
        cache.clear()
        env_patcher = patch.dict('os.environ', {'GOOGLE_PLACES_API_KEY': ''})
        env_patcher.start()
        self.addCleanup(env_patcher.stop)
        self.client = APIClient()

    @staticmethod
    def _mock_response(payload):
        response = MagicMock()
        response.read.return_value = json.dumps(payload).encode('utf-8')
        return response

    @patch('urllib.request.urlopen', side_effect=TimeoutError)
    def test_clinical_query_with_place_word_is_not_misclassified_as_location(
        self,
        mock_urlopen,
    ):
        response = self.client.get(
            '/api/doctors/india-directory/',
            {
                'q': 'Civil Hospital Malegaon',
                'state': 'Maharashtra',
                'district': 'Nashik',
                'taluka': 'Malegaon',
                'city': 'Malegaon',
            },
        )
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        rows = payload['public_map_clinics']
        self.assertIn(
            'Civil Hospital, Malegaon',
            [row['name'] for row in rows],
        )
        self.assertTrue(all(row['source'] == 'catalog' for row in rows))
        self.assertEqual(
            payload['resolved_location']['area'],
            'Malegaon',
        )
        self.assertEqual(
            payload['exact_google_maps_search_url'],
            'https://www.google.com/maps/search/?api=1&query='
            + quote_plus('Civil Hospital Malegaon')
            + '+'
            + quote_plus('Malegaon, Nashik, Maharashtra'),
        )

    @patch('urllib.request.urlopen', side_effect=TimeoutError)
    def test_zero_match_query_still_returns_exact_google_maps_search_url(
        self,
        mock_urlopen,
    ):
        response = self.client.get(
            '/api/doctors/india-directory/',
            {'q': 'Unique Remote Clinic Barmer'},
        )
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload['public_map_clinics'], [])
        self.assertIsNone(payload['resolved_location'])
        self.assertEqual(
            payload['exact_google_maps_search_url'],
            'https://www.google.com/maps/search/?api=1&query='
            + quote_plus('Unique Remote Clinic Barmer'),
        )

    @patch('urllib.request.urlopen', side_effect=TimeoutError)
    def test_imported_search_falls_back_globally_when_local_search_is_empty(
        self,
        mock_urlopen,
    ):
        PublicClinicDirectory.objects.create(
            external_id='global-fallback-dental',
            name='Orbit Dental Studio',
            specialty='Dentistry',
            medical_system='DENTISTRY',
            city='Pune',
            district='Pune',
            state='Maharashtra',
            pincode='411001',
            source='CSV_IMPORT',
        )
        response = self.client.get(
            '/api/doctors/india-directory/',
            {
                'q': 'Orbit Dental',
                'state': 'Maharashtra',
                'district': 'Nashik',
                'taluka': 'Malegaon',
                'city': 'Malegaon',
            },
        )
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        imported_rows = [
            row
            for row in payload['public_map_clinics']
            if row.get('source') == 'CSV_IMPORT'
        ]
        self.assertEqual(
            [row['name'] for row in imported_rows],
            ['Orbit Dental Studio'],
        )
        self.assertEqual(
            payload['exact_google_maps_search_url'],
            'https://www.google.com/maps/search/?api=1&query='
            + quote_plus('Orbit Dental')
            + '+'
            + quote_plus('Malegaon, Nashik, Maharashtra'),
        )

    @patch('urllib.request.urlopen')
    def test_google_places_results_merge_before_openstreetmap_and_cache(
        self,
        mock_urlopen,
    ):
        calls = []

        def fake_urlopen(request, timeout=None):
            url = request.full_url
            if 'maps.googleapis.com' in url:
                calls.append(('places', url, timeout))
                return self._mock_response(
                    {
                        'status': 'OK',
                        'results': [
                            {
                                'place_id': 'ChIJ_ORBIT_PLACE_1',
                                'name': 'Orbit Multispeciality Hospital',
                                'formatted_address': (
                                    'Baner Road, Pune, Maharashtra 411045, India'
                                ),
                                'geometry': {
                                    'location': {
                                        'lat': 18.559,
                                        'lng': 73.78,
                                    }
                                },
                                'types': ['hospital', 'health'],
                                'business_status': 'OPERATIONAL',
                            },
                            {
                                'place_id': 'ChIJ_CLOSED_PLACE',
                                'name': 'Orbit Closed Clinic',
                                'formatted_address': 'Pune, Maharashtra',
                                'types': ['clinic'],
                                'business_status': 'CLOSED_PERMANENTLY',
                            },
                        ],
                    }
                )
            if 'nominatim.openstreetmap.org' in url:
                calls.append(('nominatim', url, timeout))
                return self._mock_response([])
            raise AssertionError(f'Unexpected URL: {url}')

        mock_urlopen.side_effect = fake_urlopen
        params = {
            'q': 'Dental Clinic',
            'city': 'Pune',
            'state': 'Maharashtra',
        }
        with patch.dict(
            'os.environ',
            {'GOOGLE_PLACES_API_KEY': 'test-google-key'},
        ):
            response = self.client.get(
                '/api/doctors/india-directory/',
                params,
            )
            self.assertEqual(response.status_code, 200)
            payload = response.json()
            rows = payload['public_map_clinics']
            google_rows = [
                row for row in rows if row.get('source') == 'google_places'
            ]
            self.assertEqual(len(google_rows), 1)
            place = google_rows[0]
            self.assertEqual(place['name'], 'Orbit Multispeciality Hospital')
            self.assertEqual(place['specialty'], 'Multi-Specialty Hospital')
            self.assertEqual(place['medical_system'], 'HOSPITAL')
            self.assertEqual(place['place_id'], 'ChIJ_ORBIT_PLACE_1')
            self.assertEqual(
                place['formatted_address'],
                'Baner Road, Pune, Maharashtra 411045, India',
            )
            self.assertEqual(place['address'], place['formatted_address'])
            self.assertEqual(place['city'], 'Pune')
            self.assertEqual(place['district'], 'Pune')
            self.assertEqual(place['state'], 'Maharashtra')
            self.assertEqual(place['pincode'], '411045')
            self.assertEqual(place['lat'], 18.559)
            self.assertEqual(place['lng'], 73.78)
            self.assertEqual(
                place['google_maps_url'],
                'https://www.google.com/maps/search/?api=1&query='
                'Orbit+Multispeciality+Hospital'
                '&query_place_id=ChIJ_ORBIT_PLACE_1',
            )
            self.assertEqual(
                place['claim_prefill']['google_maps_url'],
                place['google_maps_url'],
            )
            self.assertFalse(
                any(row['name'] == 'Orbit Closed Clinic' for row in rows)
            )
            catalog_indices = [
                index
                for index, row in enumerate(rows)
                if row['source'] == 'catalog'
            ]
            google_index = rows.index(place)
            self.assertTrue(catalog_indices)
            self.assertLess(max(catalog_indices), google_index)
            self.assertEqual(
                payload['exact_google_maps_search_url'],
                'https://www.google.com/maps/search/?api=1&query='
                + quote_plus('Dental Clinic')
                + '+'
                + quote_plus('Pune, Maharashtra'),
            )

            places_calls = [
                call for call in calls if call[0] == 'places'
            ]
            self.assertEqual(len(places_calls), 1)
            self.assertEqual(places_calls[0][2], 5)
            parsed_url = urlparse(places_calls[0][1])
            query = parse_qs(parsed_url.query)
            self.assertEqual(
                query['query'],
                ['Dental Clinic clinic hospital Pune, Maharashtra'],
            )
            self.assertEqual(query['region'], ['in'])
            self.assertEqual(query['key'], ['test-google-key'])

            second_response = self.client.get(
                '/api/doctors/india-directory/',
                params,
            )
            self.assertEqual(second_response.status_code, 200)
            places_calls = [
                call for call in calls if call[0] == 'places'
            ]
            self.assertEqual(len(places_calls), 1)

    @patch('urllib.request.urlopen')
    def test_google_places_is_skipped_without_api_key(self, mock_urlopen):
        mock_urlopen.return_value = self._mock_response([])
        response = self.client.get(
            '/api/doctors/india-directory/',
            {
                'q': 'Dental Clinic',
                'city': 'Pune',
                'state': 'Maharashtra',
            },
        )
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertFalse(
            any(
                row.get('source') == 'google_places'
                for row in payload['public_map_clinics']
            )
        )
        requested_urls = [
            call.args[0].full_url for call in mock_urlopen.call_args_list
        ]
        self.assertFalse(
            any('googleapis.com' in url for url in requested_urls)
        )
        self.assertEqual(
            payload['exact_google_maps_search_url'],
            'https://www.google.com/maps/search/?api=1&query='
            + quote_plus('Dental Clinic')
            + '+'
            + quote_plus('Pune, Maharashtra'),
        )

    @patch('urllib.request.urlopen')
    def test_google_places_error_keeps_directory_working_and_retries(
        self,
        mock_urlopen,
    ):
        places_urls = []

        def fake_urlopen(request, timeout=None):
            url = request.full_url
            if 'maps.googleapis.com' in url:
                places_urls.append(url)
                raise URLError('places unavailable')
            return self._mock_response([])

        mock_urlopen.side_effect = fake_urlopen
        params = {
            'q': 'Dental Clinic',
            'city': 'Pune',
            'state': 'Maharashtra',
        }
        expected_exact_url = (
            'https://www.google.com/maps/search/?api=1&query='
            + quote_plus('Dental Clinic')
            + '+'
            + quote_plus('Pune, Maharashtra')
        )
        with patch.dict(
            'os.environ',
            {'GOOGLE_PLACES_API_KEY': 'test-google-key'},
        ):
            first_response = self.client.get(
                '/api/doctors/india-directory/',
                params,
            )
            self.assertEqual(first_response.status_code, 200)
            first_payload = first_response.json()
            self.assertEqual(
                first_payload['exact_google_maps_search_url'],
                expected_exact_url,
            )
            self.assertTrue(first_payload['public_map_clinics'])
            self.assertFalse(
                any(
                    row.get('source') == 'google_places'
                    for row in first_payload['public_map_clinics']
                )
            )
            self.assertEqual(len(places_urls), 1)
            second_response = self.client.get(
                '/api/doctors/india-directory/',
                params,
            )
            self.assertEqual(second_response.status_code, 200)
            self.assertEqual(len(places_urls), 2)


@override_settings(DEBUG=True)
class IndiaDirectorySuggestClinicTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()

    def test_save_full_place_link_persists_dedupes_and_is_searchable(self):
        maps_url = (
            'https://www.google.com/maps/place/'
            'Lifeline+Hospital,+Malegaon,+Maharashtra+423203/'
            '@20.55,74.53,17z/data=!4m6!3m5!1s0x123:0x456'
            '!8m2!3d20.5579!4d74.5285?query_place_id=ChIJTestPlace123'
        )
        with patch('urllib.request.urlopen') as mock_urlopen:
            response = self.client.post(
                '/api/doctors/india-directory/suggest/',
                {'google_maps_url': maps_url},
                format='json',
            )
            mock_urlopen.assert_not_called()
        self.assertEqual(response.status_code, 201)
        payload = response.json()
        self.assertTrue(payload['created'])
        clinic = payload['clinic']
        self.assertEqual(clinic['name'], 'Lifeline Hospital')
        self.assertEqual(clinic['osm_id'], 'google-places-ChIJTestPlace123')
        self.assertEqual(clinic['specialty'], 'Multi-Specialty Hospital')
        self.assertEqual(clinic['medical_system'], 'HOSPITAL')
        self.assertEqual(clinic['address'], 'Malegaon, Maharashtra 423203')
        self.assertEqual(clinic['city'], 'Malegaon')
        self.assertEqual(clinic['taluka'], 'Malegaon')
        self.assertEqual(clinic['district'], 'Nashik')
        self.assertEqual(clinic['state'], 'Maharashtra')
        self.assertEqual(clinic['pincode'], '423203')
        self.assertEqual(clinic['source'], 'GOOGLE_MAPS_LINK')
        self.assertEqual(
            clinic['google_maps_url'],
            'https://www.google.com/maps/search/?api=1&query='
            'Lifeline+Hospital&query_place_id=ChIJTestPlace123',
        )
        record = PublicClinicDirectory.objects.get(
            external_id='google-places-ChIJTestPlace123'
        )
        self.assertEqual(record.latitude, 20.5579)
        self.assertEqual(record.longitude, 74.5285)
        self.assertEqual(record.source, 'GOOGLE_MAPS_LINK')

        with patch('urllib.request.urlopen', side_effect=TimeoutError):
            search_response = self.client.get(
                '/api/doctors/india-directory/',
                {
                    'q': 'Lifeline Hospital',
                    'state': 'Maharashtra',
                    'district': 'Nashik',
                    'city': 'Malegaon',
                },
            )
        self.assertEqual(search_response.status_code, 200)
        saved_rows = [
            row
            for row in search_response.json()['public_map_clinics']
            if row['osm_id'] == 'google-places-ChIJTestPlace123'
        ]
        self.assertEqual(len(saved_rows), 1)
        self.assertEqual(saved_rows[0]['source'], 'GOOGLE_MAPS_LINK')

        with patch('urllib.request.urlopen') as mock_urlopen:
            repeated_response = self.client.post(
                '/api/doctors/india-directory/suggest/',
                {'google_maps_url': maps_url},
                format='json',
            )
            mock_urlopen.assert_not_called()
        self.assertEqual(repeated_response.status_code, 200)
        self.assertFalse(repeated_response.json()['created'])
        self.assertEqual(
            PublicClinicDirectory.objects.filter(
                external_id='google-places-ChIJTestPlace123'
            ).count(),
            1,
        )

    @patch('urllib.request.urlopen')
    def test_short_link_is_resolved_with_overrides_and_stored(
        self,
        mock_urlopen,
    ):
        redirect_response = MagicMock()
        redirect_response.geturl.return_value = (
            'https://www.google.com/maps/place/Sai+Clinic/'
            '@19.076,72.8777,17z/data=!4m6!3m5!1s0xabc:0xdef'
            '!8m2!3d19.076!4d72.8777'
        )
        mock_urlopen.return_value = redirect_response
        response = self.client.post(
            '/api/doctors/india-directory/suggest/',
            {
                'google_maps_url': 'https://maps.app.goo.gl/abc123',
                'clinic_name': 'Sai Clinic',
                'city': 'Mumbai',
                'district': 'Mumbai',
                'state': 'Maharashtra',
            },
            format='json',
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(mock_urlopen.call_count, 1)
        call = mock_urlopen.call_args
        self.assertEqual(
            call.args[0].full_url,
            'https://maps.app.goo.gl/abc123',
        )
        self.assertEqual(call.kwargs['timeout'], 5)
        redirect_response.geturl.assert_called_once()
        redirect_response.close.assert_called_once()
        clinic = response.json()['clinic']
        self.assertTrue(clinic['osm_id'].startswith('google-maps-link-'))
        self.assertEqual(clinic['name'], 'Sai Clinic')
        self.assertEqual(clinic['city'], 'Mumbai')
        self.assertEqual(clinic['district'], 'Mumbai')
        self.assertEqual(clinic['state'], 'Maharashtra')
        self.assertEqual(clinic['address'], 'Mumbai, Maharashtra')
        self.assertEqual(
            clinic['google_maps_url'],
            'https://www.google.com/maps/search/?api=1&query=19.076,72.8777',
        )
        self.assertEqual(clinic['source'], 'GOOGLE_MAPS_LINK')
        self.assertEqual(PublicClinicDirectory.objects.count(), 1)

    @patch('urllib.request.urlopen')
    def test_invalid_and_generic_links_are_rejected(self, mock_urlopen):
        invalid_urls = (
            '',
            'not a url',
            'https://evil.example/maps/place/Clinic',
            'https://www.google.com.evil.example/maps/place/Clinic',
            'https://maps.app.goo.gl.evil.example/abc',
            'https://www.google.com/maps',
        )
        for url in invalid_urls:
            with self.subTest(url=url):
                response = self.client.post(
                    '/api/doctors/india-directory/suggest/',
                    {'google_maps_url': url},
                    format='json',
                )
                self.assertEqual(response.status_code, 400)
        mock_urlopen.assert_not_called()
        self.assertEqual(PublicClinicDirectory.objects.count(), 0)

    @patch('urllib.request.urlopen')
    def test_short_link_resolving_outside_google_is_rejected(
        self,
        mock_urlopen,
    ):
        redirect_response = MagicMock()
        redirect_response.geturl.return_value = (
            'https://evil.example/maps/place/Clinic'
        )
        mock_urlopen.return_value = redirect_response
        response = self.client.post(
            '/api/doctors/india-directory/suggest/',
            {'google_maps_url': 'https://maps.app.goo.gl/outside'},
            format='json',
        )
        self.assertEqual(response.status_code, 400)
        redirect_response.close.assert_called_once()
        self.assertEqual(PublicClinicDirectory.objects.count(), 0)
